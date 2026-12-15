using System.Diagnostics;

namespace Farmi.NativeDesktop;

// Primitives for a future external updater. No live update command is exposed.
// Keep the launcher mutex and the backup lock held for the whole transaction.
internal sealed class UpdateQuiescence : IDisposable
{
    private readonly Mutex mutex;
    private readonly string backupLock;
    private bool disposed;

    private UpdateQuiescence(Mutex mutex, string backupLock)
    {
        this.mutex = mutex;
        this.backupLock = backupLock;
    }

    internal static void AssertNoPackagedProcess(string programRoot)
    {
        var node = Path.GetFullPath(Path.Combine(programRoot, "runtime", "node.exe"));
        var exe = Path.GetFullPath(Path.Combine(programRoot, "Farmi.exe"));
        foreach (var name in new[] { "Farmi", "node" })
        {
            foreach (var process in Process.GetProcessesByName(name))
            {
                using (process)
                {
                    if (process.Id == Environment.ProcessId) continue;
                    try
                    {
                        string path = process.MainModule?.FileName ??
                            throw new InvalidOperationException("No se pudo identificar un proceso.");
                        if (string.Equals(path, node, StringComparison.OrdinalIgnoreCase) ||
                            string.Equals(path, exe, StringComparison.OrdinalIgnoreCase))
                            throw new InvalidOperationException("Farmi o su runtime siguen activos.");
                    }
                    catch (InvalidOperationException) when (process.HasExited) { }
                    // Inaccessible processes are not silently assumed safe.
                }
            }
        }
    }

    internal static UpdateQuiescence Acquire(string mutexName, string backupRoot, string programRoot, Action assertTaskIdle)
    {
        // Old Farmi already refuses startup if this named mutex exists.
        var mutex = new Mutex(true, mutexName, out bool created);
        if (!created)
        {
            mutex.Dispose();
            throw new InvalidOperationException("Farmi está abierto o existe otra operación.");
        }
        var backupLock = Path.Combine(backupRoot, ".backup-lock");
        bool acquired = false;
        try
        {
            if (!Directory.Exists(backupRoot) ||
                (File.GetAttributes(backupRoot) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Directorio de respaldos no reconocido.");
            // Directory.CreateDirectory is not exclusive. CreateDirectoryW is.
            if (!CreateDirectoryW(backupLock, IntPtr.Zero))
                throw new System.ComponentModel.Win32Exception(System.Runtime.InteropServices.Marshal.GetLastWin32Error());
            acquired = true;
            assertTaskIdle();
            AssertNoPackagedProcess(programRoot);
            return new UpdateQuiescence(mutex, backupLock);
        }
        catch
        {
            try { if (acquired) Directory.Delete(backupLock, false); }
            finally { mutex.ReleaseMutex(); mutex.Dispose(); }
            throw;
        }
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, SetLastError = true)]
    [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
    internal static extern bool CreateDirectoryW(string path, IntPtr securityAttributes);

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        try { Directory.Delete(backupLock, false); }
        finally { mutex.ReleaseMutex(); mutex.Dispose(); }
    }

    // External coordinator rehearsal: hold the guard while a separate Node process
    // executes the transaction. This route is not available on an end-user PC.
    internal static int RunCiTransaction(string parent, string folder, string mode)
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") != "true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted") return 2;
        try
        {
            string temp = Path.GetFullPath(Environment.GetEnvironmentVariable("RUNNER_TEMP") ?? throw new InvalidOperationException());
            parent = Path.GetFullPath(parent);
            folder = Path.GetFullPath(folder);
            if (!string.Equals(Path.GetDirectoryName(parent), temp, StringComparison.OrdinalIgnoreCase) ||
                !Path.GetFileName(parent).StartsWith("farmi-real-update-ci-", StringComparison.Ordinal) ||
                !string.Equals(Path.GetDirectoryName(folder), parent, StringComparison.OrdinalIgnoreCase) ||
                !Path.GetFileName(folder).StartsWith("FarmiNativeProgramUpdate-", StringComparison.Ordinal) ||
                mode is not ("activate" or "recover" or "activate-real" or "recover-real")) return 3;
            var target = Path.Combine(parent, "DIFARMAS-FarmiNativeProgram-v1");
            var backups = Path.Combine(parent, "DIFARMAS-FarmiNativePilot-v1", "backups");
            var coordinator = AppContext.BaseDirectory;
            if (Path.GetFullPath(coordinator).StartsWith(parent + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) return 4;
            string name = @"Local\FarmiNativeUpdateTest-" + Path.GetFileName(parent);
            // Real scheduler state query, but a unique absent task in the hosted runner.
            string taskName = "FarmiNativePilot-Backup-CI-Update-" + Path.GetFileName(parent);
            using var guard = Acquire(name, backups, target, () => BackupScheduler.AssertCiTaskAbsent(taskName));
            var psi = new ProcessStartInfo(Path.Combine(coordinator, "runtime", "node.exe"))
            {
                UseShellExecute = false, CreateNoWindow = true
            };
            var workspace = Environment.GetEnvironmentVariable("GITHUB_WORKSPACE") ?? throw new InvalidOperationException();
            psi.ArgumentList.Add(Path.Combine(workspace, "native", "program-update-stage.mjs"));
            foreach (string arg in new[] { "--ci-transaction", parent, folder, mode }) psi.ArgumentList.Add(arg);
            using var child = Process.Start(psi) ?? throw new InvalidOperationException();
            child.WaitForExit();
            return child.ExitCode == 0 ? 0 : 5;
        }
        catch { return 6; }
    }

    // Only hosted Windows CI, disposable directory and uniquely named mutex.
    internal static void SyntheticTest(string programRoot, Action assertTaskIdle)
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") != "true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted")
            throw new InvalidOperationException("CI alojada requerida.");
        var temp = Environment.GetEnvironmentVariable("RUNNER_TEMP") ??
            throw new InvalidOperationException("Directorio CI ausente.");
        string fixture = Path.Combine(temp, "farmi-update-guard-" + Guid.NewGuid().ToString("N"));
        string name = @"Local\FarmiNativeUpdateTest-" + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(fixture);
        string lockPath = Path.Combine(fixture, ".backup-lock");
        static void ExpectBlocked(Action action)
        {
            bool blocked = false;
            try { action(); }
            catch (InvalidOperationException) { blocked = true; }
            catch (System.ComponentModel.Win32Exception) { blocked = true; }
            if (!blocked) throw new Exception("Se admitió una operación que debía bloquearse.");
        }
        try
        {
            using (var held = new Mutex(true, name, out bool created))
            {
                if (!created) throw new Exception("Mutex sintético ocupado.");
                try { ExpectBlocked(() => { using var guard = Acquire(name, fixture, programRoot, assertTaskIdle); }); }
                finally { held.ReleaseMutex(); }
            }
            Directory.CreateDirectory(lockPath);
            ExpectBlocked(() => { using var guard = Acquire(name, fixture, programRoot, assertTaskIdle); });
            if (!Directory.Exists(lockPath)) throw new Exception("Se retiró un bloqueo ajeno.");
            Directory.Delete(lockPath);
            ExpectBlocked(() => { using var guard = Acquire(name, fixture, programRoot, () => throw new InvalidOperationException("Tarea ocupada.")); });
            if (Directory.Exists(lockPath)) throw new Exception("Bloqueo propio no liberado.");
            var psi = new ProcessStartInfo(Path.Combine(programRoot, "runtime", "node.exe"))
            {
                UseShellExecute = false, CreateNoWindow = true
            };
            psi.ArgumentList.Add("-e"); psi.ArgumentList.Add("setInterval(()=>{},1000)");
            using (var child = Process.Start(psi) ?? throw new Exception("No se inició runtime sintético."))
            {
                try
                {
                    if (child.HasExited) throw new Exception("Runtime sintético finalizó.");
                    ExpectBlocked(() => { using var guard = Acquire(name, fixture, programRoot, assertTaskIdle); });
                }
                finally { if (!child.HasExited) { child.Kill(); child.WaitForExit(); } }
            }
            if (Directory.Exists(lockPath)) throw new Exception("Bloqueo propio no liberado.");
            using (var guard = Acquire(name, fixture, programRoot, assertTaskIdle))
            {
                if (!Directory.Exists(lockPath)) throw new Exception("Bloqueo no adquirido.");
                ExpectBlocked(() => { using var other = Acquire(name, fixture, programRoot, assertTaskIdle); });
            }
            if (Directory.Exists(lockPath)) throw new Exception("Bloqueo no liberado.");
        }
        finally { Directory.Delete(fixture, false); }
    }
}
