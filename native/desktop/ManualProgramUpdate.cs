using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace Farmi.NativeDesktop;

// Narrow pilot supervisor. The executable itself owns all renames; the Node
// subprocess is read-only, so it cannot continue a swap after its parent dies.
internal static class ManualProgramUpdate
{
    [StructLayout(LayoutKind.Sequential)]
    private struct SessionInfo { public int Id; public IntPtr Station; public int State; }
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool WTSEnumerateSessionsW(IntPtr server, int reserved, int version, out IntPtr sessions, out int count);
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern bool WTSQuerySessionInformationW(IntPtr server, int id, int infoClass, out IntPtr buffer, out int bytes);
    [DllImport("wtsapi32.dll")]
    private static extern void WTSFreeMemory(IntPtr memory);

    private static void AssertSingleInteractiveSession()
    {
        using var current = Process.GetCurrentProcess();
        int id = current.SessionId;
        if (id == 0 || !WTSEnumerateSessionsW(IntPtr.Zero, 0, 1, out var sessions, out int count))
            throw new InvalidOperationException("No se pudo confirmar la sesión única de Windows.");
        bool currentFound = false;
        try
        {
            for (int i = 0; i < count; i++)
            {
                var session = Marshal.PtrToStructure<SessionInfo>(IntPtr.Add(sessions, i * Marshal.SizeOf<SessionInfo>()));
                // Session 0 is services; listener and down/reset states are not logged-in users.
                if (session.Id == 0 || session.State is 7 or 8 or 9) continue;
                if (!WTSQuerySessionInformationW(IntPtr.Zero, session.Id, 5, out var buffer, out _))
                    throw new InvalidOperationException("No se pudo comprobar otra sesión de Windows.");
                try
                {
                    if (string.IsNullOrWhiteSpace(Marshal.PtrToStringUni(buffer))) continue;
                    if (session.Id != id) throw new InvalidOperationException("Cierra las otras sesiones de Windows antes de actualizar.");
                    currentFound = true;
                }
                finally { WTSFreeMemory(buffer); }
            }
        }
        finally { WTSFreeMemory(sessions); }
        if (!currentFound) throw new InvalidOperationException("Sesión interactiva no confirmada.");
    }

    private static void AssertPlainDirectory(string path)
    {
        for (DirectoryInfo? d = new(path); d != null; d = d.Parent)
            if (!d.Exists || (d.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Directorio redirigido o inexistente.");
    }

    private static bool Within(string path, string root)
    {
        string p = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
        string r = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar);
        return p.Equals(r, StringComparison.OrdinalIgnoreCase) || p.StartsWith(r + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
    }

    private static void EnsureSeparate(string path, params string[] forbidden)
    {
        foreach (var root in forbidden)
            if (Within(path, root) || Within(root, path))
                throw new InvalidOperationException("El coordinador y el código deben estar separados de la instalación.");
    }

    private static (string State, string Intent) Inspect(string script, string coordinator, string folder,
        string mode, string oldHash, string newHash, string backupId, string parent)
    {
        var psi = new ProcessStartInfo(Path.Combine(coordinator, "runtime", "node.exe"))
        {
            UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
            WorkingDirectory = Path.GetDirectoryName(script)!
        };
        // Pin the OS-derived profile; don't accept an override of the local target.
        psi.Environment["LOCALAPPDATA"] = parent;
        psi.Environment.Remove("NODE_OPTIONS");
        psi.Environment.Remove("NODE_PATH");
        psi.Environment.Remove("FARMI_PG_BIN");
        foreach (var arg in new[] { script, "--local-inspect", folder, mode, oldHash, newHash, backupId, coordinator })
            psi.ArgumentList.Add(arg);
        using var child = Process.Start(psi) ?? throw new InvalidOperationException("No se inició el verificador.");
        var output = child.StandardOutput.ReadToEndAsync();
        var error = child.StandardError.ReadToEndAsync();
        if (!child.WaitForExit(180000))
        {
            child.Kill(); child.WaitForExit();
            throw new InvalidOperationException("No se completó la verificación.");
        }
        if (child.ExitCode != 0)
            throw new InvalidOperationException("Paquetes, estado o respaldo no confirmados: " + error.GetAwaiter().GetResult().Trim());
        using var doc = JsonDocument.Parse(output.GetAwaiter().GetResult());
        return (doc.RootElement.GetProperty("state").GetString()!, doc.RootElement.GetProperty("intent").GetString()!);
    }

    private static void Execute(string parent, string folder, string script, string coordinator,
        string mode, string oldHash, string newHash, string backupId, string mutexName, Action idle, Action sessionCheck)
    {
        var target = Path.Combine(parent, "DIFARMAS-FarmiNativeProgram-v1");
        var backups = Path.Combine(parent, "DIFARMAS-FarmiNativePilot-v1", "backups");
        using var guard = UpdateQuiescence.Acquire(mutexName, backups, target, idle);
        var operationLock = Path.Combine(parent, ".farmi-program-update-lock");
        // Exclusive acquisition; never remove a preexisting/unknown lock.
        if (!UpdateQuiescence.CreateDirectoryW(operationLock, IntPtr.Zero))
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        try
        {
            var verified = Inspect(script, coordinator, folder, mode, oldHash, newHash, backupId, parent);
            var candidate = Path.Combine(folder, "candidate");
            var parked = Path.Combine(folder, "parked");
            var intent = Path.Combine(folder, "activation-intent.json");
            // Recheck immediately before the first rename. This is a supervised
            // single-user pilot, not protection against arbitrary manual writes.
            sessionCheck(); idle(); UpdateQuiescence.AssertNoPackagedProcess(target);
            if (mode == "activate")
            {
                if (verified.State != "initial") throw new InvalidOperationException("Estado inicial no confirmado.");
                using (var stream = new FileStream(intent, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    stream.Write(Encoding.UTF8.GetBytes(verified.Intent));
                    stream.Flush(true);
                }
                Directory.Move(target, parked);
                Directory.Move(candidate, target);
            }
            else
            {
                if (verified.State == "active") Directory.Move(target, candidate);
                if (verified.State is "active" or "parked") Directory.Move(parked, target);
                else if (verified.State != "initial") throw new InvalidOperationException("Estado de recuperación desconocido.");
            }
            Inspect(script, coordinator, folder, mode == "activate" ? "verify-active" : "verify-restored", oldHash, newHash, backupId, parent);
        }
        finally { Directory.Delete(operationLock, false); }
    }

    // Same transaction implementation, isolated hosted CI fixture only. No UI or
    // real user/session mutation; the actual interactive-session check is manual.
    internal static int RunCi(string parent, string folder, string mode, string oldHash, string newHash, string backupId)
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") != "true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted") return 2;
        try
        {
            var temp = Path.GetFullPath(Environment.GetEnvironmentVariable("RUNNER_TEMP") ?? throw new InvalidOperationException());
            parent = Path.GetFullPath(parent); folder = Path.GetFullPath(folder);
            if (!string.Equals(Path.GetDirectoryName(parent), temp, StringComparison.OrdinalIgnoreCase) ||
                !Path.GetFileName(parent).StartsWith("farmi-real-update-ci-", StringComparison.Ordinal) ||
                !string.Equals(Path.GetDirectoryName(folder), parent, StringComparison.OrdinalIgnoreCase) ||
                !Path.GetFileName(folder).StartsWith("FarmiNativeProgramUpdate-", StringComparison.Ordinal) ||
                mode is not ("activate" or "recover")) return 3;
            var coordinator = Path.GetFullPath(AppContext.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar);
            var workspace = Environment.GetEnvironmentVariable("GITHUB_WORKSPACE") ?? throw new InvalidOperationException();
            var script = Path.Combine(workspace, "native", "program-update-stage.mjs");
            EnsureSeparate(coordinator, parent);
            Execute(parent, folder, script, coordinator, mode, oldHash, newHash, backupId,
                @"Local\FarmiNativeUpdateTest-" + Path.GetFileName(parent),
                () => BackupScheduler.AssertCiTaskAbsent("FarmiNativePilot-Backup-CI-Update-" + Path.GetFileName(parent)), () => {});
            return 0;
        }
        catch { return 7; }
    }

    internal static int Run(string mode, string folder, string script, string oldHash, string newHash, string backupId)
    {
        if (mode is not ("activate" or "recover")) return 2;
        try
        {
            var parent = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var target = Path.Combine(parent, "DIFARMAS-FarmiNativeProgram-v1");
            var data = Path.Combine(parent, "DIFARMAS-FarmiNativePilot-v1");
            var backups = Path.Combine(data, "backups");
            folder = Path.GetFullPath(folder); script = Path.GetFullPath(script);
            var coordinator = Path.GetFullPath(AppContext.BaseDirectory).TrimEnd(Path.DirectorySeparatorChar);
            if (!string.Equals(Path.GetDirectoryName(folder), parent, StringComparison.OrdinalIgnoreCase) ||
                !Path.GetFileName(folder).StartsWith("FarmiNativeProgramUpdate-", StringComparison.Ordinal) ||
                Path.GetFileName(script) != "program-update-stage.mjs" ||
                Path.GetFileName(Path.GetDirectoryName(script)) != "native")
                throw new InvalidOperationException("Rutas de actualización no reconocidas.");
            foreach (var path in new[] { parent, data, backups, folder, coordinator, Path.GetDirectoryName(script)! })
                AssertPlainDirectory(path);
            if ((File.GetAttributes(script) & FileAttributes.ReparsePoint) != 0)
                throw new InvalidOperationException("Verificador redirigido.");
            EnsureSeparate(coordinator, target, data, folder);
            EnsureSeparate(Path.GetDirectoryName(script)!, target, data, folder);
            AssertSingleInteractiveSession();
            string sid = WindowsIdentity.GetCurrent().User?.Value ?? throw new InvalidOperationException();
            // The first corrected pilot has no registered backup task. Do not remove
            // or disable any task automatically, including ones from earlier pilots.
            Action idle = () => BackupScheduler.AssertLocalTaskAbsent(sid);
            Execute(parent, folder, script, coordinator, mode, oldHash, newHash, backupId,
                @"Local\FarmiNativePilot-v1-" + sid, idle, AssertSingleInteractiveSession);
            MessageBox.Show(mode == "activate" ? "Programa actualizado. La versión anterior se conserva. Comprueba Farmi antes de configurar los respaldos." :
                "Programa anterior recuperado. No se restauró ni modificó la base de datos.", "Farmi · actualización supervisada");
            return 0;
        }
        catch (Exception ex)
        {
            MessageBox.Show("Operación no confirmada. Conserva todas las carpetas y no elimines bloqueos.\n" + ex.Message,
                "Farmi · revisión requerida", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}
