using Microsoft.Win32;

namespace Farmi.NativeDesktop;

internal enum StartupState { Disabled, Enabled, Conflict }

internal static class StartupRegistration
{
    internal const string Name = "DIFARMAS-FarmiNativePilot-v1";
    private const string RunPath = @"Software\Microsoft\Windows\CurrentVersion\Run";

    internal static string Command(string executable)
    {
        if (!Path.IsPathFullyQualified(executable) || executable.Contains('"') || executable.Contains('%') || executable.Contains('\r') || executable.Contains('\n'))
            throw new InvalidOperationException("Ruta de inicio no admitida.");
        return "\"" + Path.GetFullPath(executable) + "\" --autostart";
    }

    internal static bool IsInstalled(string executable)
    {
        var expected = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DIFARMAS-FarmiNativeProgram-v1", "Farmi.exe");
        return File.Exists(executable) && string.Equals(Path.GetFullPath(executable), Path.GetFullPath(expected), StringComparison.OrdinalIgnoreCase);
    }

    internal static StartupState State(RegistryKey? key, string command)
    {
        if (key == null || !key.GetValueNames().Contains(Name, StringComparer.OrdinalIgnoreCase)) return StartupState.Disabled;
        return key.GetValueKind(Name) == RegistryValueKind.String &&
            string.Equals(key.GetValue(Name, null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string, command, StringComparison.Ordinal)
            ? StartupState.Enabled : StartupState.Conflict;
    }

    internal static void Change(RegistryKey key, string command, bool enable)
    {
        var state = State(key, command);
        if (state == StartupState.Conflict) throw new InvalidOperationException("Existe un registro de inicio distinto; no se modifica.");
        if (enable && state == StartupState.Disabled) key.SetValue(Name, command, RegistryValueKind.String);
        if (!enable && state == StartupState.Enabled) key.DeleteValue(Name, throwOnMissingValue: false);
    }

    internal static StartupState Read(string executable)
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunPath, writable: false);
        return State(key, Command(executable));
    }

    internal static void Set(string executable, bool enable)
    {
        if (!IsInstalled(executable)) throw new InvalidOperationException("Se requiere Farmi instalado.");
        var command = Command(executable);
        using var key = Registry.CurrentUser.OpenSubKey(RunPath, writable: true);
        if (key == null && !enable) return;
        if (key != null) { Change(key, command, enable); return; }
        using var created = Registry.CurrentUser.CreateSubKey(RunPath, writable: true) ?? throw new InvalidOperationException("Registro de inicio no disponible.");
        Change(created, command, enable);
    }

    // Runs only in hosted Windows CI and uses a unique disposable registry key,
    // never the user's actual Run key or a registered startup action.
    internal static int SyntheticTest()
    {
        if (Environment.GetEnvironmentVariable("GITHUB_ACTIONS") != "true" || Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") != "github-hosted") return 2;
        var path = @"Software\DIFARMAS-FarmiNativeTest-" + Guid.NewGuid().ToString("N");
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(path, writable: true) ?? throw new InvalidOperationException();
            var command = Command(@"C:\Program Files\Farmi\Farmi.exe");
            if (command != "\"C:\\Program Files\\Farmi\\Farmi.exe\" --autostart") return 3;
            if (State(key, command) != StartupState.Disabled) return 4;
            Change(key, command, true);
            if (State(key, command) != StartupState.Enabled) return 5;
            Change(key, command, false);
            if (State(key, command) != StartupState.Disabled) return 6;
            key.SetValue(Name, "unrelated", RegistryValueKind.String);
            if (State(key, command) != StartupState.Conflict) return 7;
            foreach (var enable in new[] { true, false })
            {
                bool blocked = false;
                try { Change(key, command, enable); } catch (InvalidOperationException) { blocked = true; }
                if (!blocked || (string?)key.GetValue(Name) != "unrelated") return 8;
            }
            return 0;
        }
        finally { Registry.CurrentUser.DeleteSubKeyTree(path, throwOnMissingSubKey: false); }
    }
}
