using System.Globalization;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Xml.Linq;

namespace Farmi.NativeDesktop;

// Native Task Scheduler 2.0 COM API. No shell, PowerShell script, elevation or stored password.
internal static class BackupScheduler
{
    private const string Marker = "FARMI_NATIVE_PILOT_BACKUP_V1";
    private const int FileNotFound = unchecked((int)0x80070002);
    private const int Create = 2, Update = 4, InteractiveToken = 3;
    private static readonly XNamespace Ns = "http://schemas.microsoft.com/windows/2004/02/mit/task";
    private sealed record Spec(string Sid, string Name, string Root, string Node, string Arguments, string Pg, string Home);

    private static string SafePath(string path)
    {
        if (!Path.IsPathFullyQualified(path) || path.IndexOfAny(new[] { '"', '%', '\r', '\n' }) >= 0)
            throw new InvalidOperationException("Ruta de respaldo no admitida.");
        return Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
    }

    private static Spec GetSpec(string exe, bool test)
    {
        if (!StartupRegistration.IsInstalled(exe)) throw new InvalidOperationException("Programa no instalado.");
        var sid = WindowsIdentity.GetCurrent().User?.Value ?? throw new InvalidOperationException("Usuario no identificado.");
        string root = SafePath(Path.GetDirectoryName(exe)!);
        string node = SafePath(Path.Combine(root, "runtime", "node.exe"));
        string launcher = SafePath(Path.Combine(root, "native", "launcher.mjs"));
        string pg = Path.Combine(root, "postgres", "bin");
        if (!File.Exists(Path.Combine(pg, "postgres.exe")))
            pg = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "PostgreSQL", "17", "bin");
        pg = SafePath(pg);
        string home = SafePath(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DIFARMAS-FarmiNativePilot-v1"));
        foreach (var f in new[] { node, launcher, Path.Combine(pg, "pg_dump.exe"), Path.Combine(pg, "pg_restore.exe"), Path.Combine(home, "installation.json") })
            if (!File.Exists(f)) throw new InvalidOperationException("Componentes locales incompletos.");
        var name = "FarmiNativePilot-Backup-v1-" + sid + (test ? "-CI-" + Guid.NewGuid().ToString("N") : "");
        return new Spec(sid, name, root, node, $"\"{launcher}\" backup-scheduled \"{pg}\" \"{home}\"", pg, home);
    }

    private static XElement E(string n, params object[] content) => new(Ns + n, content);
    private static string BuildXml(Spec spec, bool enabled)
    {
        string start = DateTime.Today.AddHours(18).ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);
        var task = E("Task", new XAttribute("version", "1.4"),
            E("RegistrationInfo", E("Description", Marker)),
            E("Triggers",
                E("CalendarTrigger", E("Repetition", E("Interval", "PT1H"), E("Duration", "P1D"), E("StopAtDurationEnd", "false")),
                    E("StartBoundary", start), E("Enabled", "true"), E("ScheduleByDay", E("DaysInterval", "1"))),
                E("LogonTrigger", E("Enabled", "true"), E("UserId", spec.Sid))),
            E("Principals", E("Principal", new XAttribute("id", "LocalUser"), E("UserId", spec.Sid), E("LogonType", "InteractiveToken"), E("RunLevel", "LeastPrivilege"))),
            E("Settings", E("MultipleInstancesPolicy", "IgnoreNew"), E("DisallowStartIfOnBatteries", "false"),
                E("StopIfGoingOnBatteries", "false"), E("StartWhenAvailable", "true"),
                E("RunOnlyIfNetworkAvailable", "false"), E("Enabled", enabled ? "true" : "false"),
                E("WakeToRun", "false"), E("ExecutionTimeLimit", "PT30M"),
                E("RestartOnFailure", E("Interval", "PT30M"), E("Count", "3"))),
            E("Actions", new XAttribute("Context", "LocalUser"), E("Exec", E("Command", spec.Node), E("Arguments", spec.Arguments), E("WorkingDirectory", spec.Root))));
        return task.ToString(SaveOptions.DisableFormatting);
    }

    private static dynamic Connect()
    {
        var type = Type.GetTypeFromProgID("Schedule.Service", throwOnError: true)!;
        dynamic svc = Activator.CreateInstance(type)!;
        svc.Connect();
        return svc.GetFolder(@"\");
    }

    private static object? Find(dynamic folder, string name)
    {
        try { return (object)folder.GetTask(name); }
        // .NET COM interop maps HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)
        // to FileNotFoundException on some Windows/.NET versions instead of
        // COMException. Match the precise HRESULT, not the managed exception type.
        // Permission, RPC, invalid path and other errors must still propagate.
        catch (Exception ex) when (ex.HResult == FileNotFound) { return null; }
    }

    private static string ToSid(string user)
    {
        if (user.StartsWith("S-1-", StringComparison.OrdinalIgnoreCase)) return new SecurityIdentifier(user).Value;
        return ((SecurityIdentifier)new NTAccount(user).Translate(typeof(SecurityIdentifier))).Value;
    }

    private static void AssertOwned(dynamic task, Spec spec)
    {
        if ((string)task.Name != spec.Name || (string)task.Path != @"\" + spec.Name)
            throw new InvalidOperationException("Tarea existente no reconocida; no se modifica.");
        // Read the registered definition as XML. IActionCollection.Item exposes an
        // IAction interface; late-bound access to IExecAction members is not reliable.
        // Fail closed on any missing or ambiguous identity/action field.
        string xml = (string)task.Xml;
        AssertOwnedXml(xml, spec);
    }

    private static void AssertOwnedXml(string xml, Spec spec)
    {
        var root = XDocument.Parse(xml).Root;
        if (root?.Name != Ns + "Task" ||
            (string?)root.Element(Ns + "RegistrationInfo")?.Element(Ns + "Description") != Marker)
            throw new InvalidOperationException("Tarea existente no reconocida; no se modifica.");
        var principals = root.Element(Ns + "Principals")?.Elements().ToArray();
        if (principals == null || principals.Length != 1 || principals[0].Name != Ns + "Principal")
            throw new InvalidOperationException("Identidad de tarea no reconocida; no se modifica.");
        var principal = principals[0];
        string? user = (string?)principal.Element(Ns + "UserId");
        string? logon = (string?)principal.Element(Ns + "LogonType");
        // LeastPrivilege is the documented schema default when omitted.
        string level = (string?)principal.Element(Ns + "RunLevel") ?? "LeastPrivilege";
        if (string.IsNullOrEmpty(user) || ToSid(user) != spec.Sid ||
            logon != "InteractiveToken" || level != "LeastPrivilege")
            throw new InvalidOperationException("Identidad de tarea no reconocida; no se modifica.");
        var actions = root.Element(Ns + "Actions");
        var entries = actions?.Elements().ToArray();
        if (entries == null || entries.Length != 1 || entries[0].Name != Ns + "Exec" ||
            string.IsNullOrEmpty((string?)principal.Attribute("id")) ||
            (string?)actions!.Attribute("Context") != (string?)principal.Attribute("id"))
            throw new InvalidOperationException("Acción de tarea no reconocida; no se modifica.");
        var action = entries[0];
        if (!string.Equals((string?)action.Element(Ns + "Command"), spec.Node, StringComparison.OrdinalIgnoreCase) ||
            !string.Equals((string?)action.Element(Ns + "WorkingDirectory"), spec.Root, StringComparison.OrdinalIgnoreCase) ||
            (string?)action.Element(Ns + "Arguments") != spec.Arguments)
            throw new InvalidOperationException("Acción de tarea no reconocida; no se modifica.");
    }

    private static string Apply(dynamic folder, Spec spec, string action, bool enabled = true)
    {
        object? existing = Find(folder, spec.Name);
        if (existing != null) AssertOwned((dynamic)existing, spec);
        if (action == "Status")
        {
            if (existing == null) return "FARMI_BACKUP_NOT_REGISTERED";
            dynamic task = existing;
            string state = (int)task.State switch { 1 => "FARMI_BACKUP_DISABLED", 2 or 3 => "FARMI_BACKUP_REGISTERED", 4 => "FARMI_BACKUP_RUNNING", _ => "FARMI_BACKUP_UNKNOWN" };
            return state + "\nFARMI_BACKUP_RESULT=" + ((int)task.LastTaskResult).ToString(CultureInfo.InvariantCulture);
        }
        if (existing != null && (int)((dynamic)existing).State == 4)
            throw new InvalidOperationException("Respaldo en ejecución; no se cambia la tarea.");
        if (action == "Remove")
        {
            if (existing != null) folder.DeleteTask(spec.Name, 0);
            if (Find(folder, spec.Name) != null) throw new InvalidOperationException("No se confirmó la retirada.");
            return "FARMI_BACKUP_NOT_REGISTERED";
        }
        if (action != "Install") throw new ArgumentException("Acción no admitida.");
        // CREATE only for an absent task, UPDATE only for a recognized one.
        object registered = folder.RegisterTask(spec.Name, BuildXml(spec, enabled),
            existing == null ? Create : Update, spec.Sid, null, InteractiveToken, null);
        AssertOwned((dynamic)registered, spec);
        return "FARMI_BACKUP_REGISTERED";
    }

    // Never disable, remove or stop a task to make an update look safe.
    // The future external updater may proceed only with an absent or already
    // disabled, fully recognized task and no running instances.
    private static void AssertTaskIdle(dynamic folder, Spec spec)
    {
        object? existing = Find(folder, spec.Name);
        if (existing == null) return;
        dynamic task = existing;
        AssertOwned(task, spec);
        if ((bool)task.Enabled || (int)task.State != 1 || (int)task.GetInstances(0).Count != 0)
            throw new InvalidOperationException("La tarea de respaldo no está inactiva.");
    }

    internal static void AssertLocalTaskAbsent(string sid)
    {
        if (sid != WindowsIdentity.GetCurrent().User?.Value)
            throw new InvalidOperationException("Identidad de tarea no reconocida.");
        if (Find(Connect(), "FarmiNativePilot-Backup-v1-" + sid) != null)
            throw new InvalidOperationException("Ya existe una tarea de respaldo. Se requiere revisión supervisada; no se modifica.");
    }

    internal static void AssertCiTaskAbsent(string name)
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") != "true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted" ||
            !name.StartsWith("FarmiNativePilot-Backup-CI-Update-", StringComparison.Ordinal))
            throw new InvalidOperationException("Consulta CI no autorizada.");
        if (Find(Connect(), name) != null)
            throw new InvalidOperationException("Tarea sintética ocupada.");
    }

    internal static string Run(string action, string exe)
    {
        var spec = GetSpec(exe, false);
        return Apply(Connect(), spec, action);
    }

    internal static int SyntheticTest()
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") != "true" ||
            Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted") return 2;
        // WinExe has no reliable console. Return a bounded diagnostic code to CI:
        // stage * 100000 + low 16 bits of HRESULT on exception;
        // stage * 100000 on an unexpected assertion. Never output paths or credentials.
        int stage = 10;
        try
        {
            var spec = GetSpec(Application.ExecutablePath, true);
            stage = 20;
            AssertOwnedXml(BuildXml(spec, false), spec);
            bool xmlRejected = false;
            try { AssertOwnedXml(BuildXml(spec with { Arguments = spec.Arguments + " invalid" }, false), spec); }
            catch (InvalidOperationException) { xmlRejected = true; }
            if (!xmlRejected) return stage * 100000;
            stage = 11;
            dynamic folder = Connect();
            stage = 12;
            if (Find(folder, spec.Name) != null) return stage * 100000;
            try
            {
                stage = 13;
                if (Apply(folder, spec, "Status") != "FARMI_BACKUP_NOT_REGISTERED") return stage * 100000;
                // Disabled test task: exercise real registration but never run the action.
                stage = 14;
                Apply(folder, spec, "Install", false);
                stage = 15;
                if (!Apply(folder, spec, "Status").StartsWith("FARMI_BACKUP_DISABLED", StringComparison.Ordinal)) return stage * 100000;
                stage = 21;
                AssertTaskIdle(folder, spec);
                UpdateQuiescence.SyntheticTest(spec.Root, () => { AssertTaskIdle(folder, spec); });
                stage = 16;
                var other = spec with { Arguments = spec.Arguments + " invalid" };
                bool rejected = false;
                try { Apply(folder, other, "Remove"); } catch (InvalidOperationException) { rejected = true; }
                if (!rejected || Find(folder, spec.Name) == null) return stage * 100000;
                stage = 17;
                Apply(folder, spec, "Remove");
                stage = 18;
                AssertTaskIdle(folder, spec);
                return Find(folder, spec.Name) == null ? 0 : stage * 100000;
            }
            finally
            {
                // Remove only the uniquely named task whose full identity matches.
                // Preserve the original stage unless cleanup itself fails.
                try
                {
                    if (Find(folder, spec.Name) != null) Apply(folder, spec, "Remove");
                }
                catch
                {
                    stage = 19;
                    throw;
                }
            }
        }
        catch (Exception ex) { return stage * 100000 + (ex.HResult & 0xFFFF); }
    }
}
