using System.Diagnostics;
using System.Security.Principal;
using System.Drawing;
using System.Windows.Forms;

namespace Farmi.NativeDesktop;

internal static class Program
{
    [STAThread]
    static void Main()
    {
        ApplicationConfiguration.Initialize();
        string sid = WindowsIdentity.GetCurrent().User?.Value ?? throw new InvalidOperationException("Usuario de Windows no identificado.");
        using var mutex = new Mutex(true, @"Local\FarmiNativePilot-v1-" + sid, out bool first);
        if (!first)
        {
            MessageBox.Show("Farmi Native ya está abierto en esta sesión de Windows.", "Farmi", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        try { Application.Run(new LauncherForm()); }
        finally { mutex.ReleaseMutex(); }
    }
}

internal sealed class LauncherForm : Form
{
    private readonly Label status = new() { AutoSize = false, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Text = "Comprobando instalación local…" };
    private readonly Button open = new() { Text = "Abrir Farmi", Enabled = false, AutoSize = true };
    private readonly Button retry = new() { Text = "Reintentar", Enabled = false, AutoSize = true };
    private readonly Button setup = new() { Text = "Preparar Farmi", Visible = false, AutoSize = true };
    private Process? service;
    private bool preparing;
    private bool ready;
    private bool closing;
    private const string Url = "http://127.0.0.1:56433/";

    public LauncherForm()
    {
        Text = "Farmi Native · DIFARMÁS";
        ClientSize = new Size(540, 195);
        MinimumSize = new Size(460, 230);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Segoe UI", 10F);
        var heading = new Label { Text = "Farmi Native", Dock = DockStyle.Top, Height = 49, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 19F, FontStyle.Bold), ForeColor = Color.FromArgb(18, 68, 60) };
        var buttons = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 51, FlowDirection = FlowDirection.LeftToRight, Padding = new Padding(12, 8, 12, 8) };
        buttons.Controls.Add(open); buttons.Controls.Add(retry); buttons.Controls.Add(setup);
        setup.Click += async (_, _) => await PrepareNewInstallation();
        var folder = new Button { Text = "Carpeta", AutoSize = true }; buttons.Controls.Add(folder);
        folder.Click += (_, _) =>
        {
            try { Process.Start(new ProcessStartInfo(AppContext.BaseDirectory) { UseShellExecute = true }); }
            catch { status.Text = "No se pudo abrir la carpeta del programa."; }
        };
        var close = new Button { Text = "Cerrar", AutoSize = true }; buttons.Controls.Add(close);
        Controls.Add(status); Controls.Add(buttons); Controls.Add(heading);
        open.Click += (_, _) => OpenBrowser();
        retry.Click += (_, _) => StartService();
        close.Click += (_, _) => Close();
        Shown += (_, _) => StartService();
        FormClosing += (_, e) =>
        {
            if (preparing)
            {
                e.Cancel = true;
                MessageBox.Show("La preparación está en curso. No cierres el programa mientras se crean los datos.", "Farmi", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            closing = true; StopOwnedService();
        };
    }
    private void OnUi(Action action)
    {
        if (closing || IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(action); } catch (InvalidOperationException) { }
    }
    private void StartService()
    {
        if (preparing || (service != null && !service.HasExited)) return;
        setup.Visible = false;
        service?.Dispose(); service = null; ready = false; open.Enabled = false; retry.Enabled = false;
        status.Text = "Iniciando y verificando PostgreSQL y Farmi…";
        // Only the packaged Node runtime and fixed launcher relative to Farmi.exe.
        var root = AppContext.BaseDirectory;
        var node = Path.Combine(root, "runtime", "node.exe");
        var launcher = Path.Combine(root, "native", "launcher.mjs");
        if (!File.Exists(node) || !File.Exists(launcher))
        {
            status.Text = "Instalación incompleta. Se requieren los archivos de Farmi y su runtime local."; retry.Enabled = true; return;
        }
        var dataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DIFARMAS-FarmiNativePilot-v1");
        if (!Directory.Exists(dataRoot))
        {
            status.Text = "Primera instalación: prepara la base local y crea tu administrador.";
            setup.Visible = true; setup.Enabled = true; retry.Enabled = true;
            return;
        }
        if (!File.Exists(Path.Combine(dataRoot, "installation.json")))
        {
            status.Text = "Instalación de datos incompleta. Requiere revisión; no se reinicializará.";
            retry.Enabled = true;
            return;
        }
        try
        {
            var psi = LocalProcess("desktop-run");
            var child = new Process { StartInfo = psi, EnableRaisingEvents = true };
            service = child;
            child.OutputDataReceived += (_, e) =>
            {
                if (e.Data == "FARMI_DESKTOP_READY")
                    OnUi(() => { if (service != child || child.HasExited || ready) return; ready = true; status.Text = "Farmi está disponible. PostgreSQL local verificado."; open.Enabled = true; OpenBrowser(); });
            };
            // Drain error output without persisting or displaying database details.
            child.ErrorDataReceived += (_, _) => { };
            child.Exited += (_, _) => OnUi(() =>
            {
                if (service != child) return;
                ready = false; open.Enabled = false; retry.Enabled = true;
                status.Text = "No se pudo mantener Farmi abierto. Revisa la instalación local o un puerto ocupado. Los datos no se eliminaron.";
            });
            if (!child.Start()) throw new InvalidOperationException("No se pudo iniciar el servicio.");
            child.BeginOutputReadLine(); child.BeginErrorReadLine();
        }
        catch
        {
            StopOwnedService(); status.Text = "No se pudo iniciar Farmi. Verifica los componentes locales."; retry.Enabled = true;
        }
    }
    private static ProcessStartInfo LocalProcess(string command)
    {
        var root = AppContext.BaseDirectory;
        var psi = new ProcessStartInfo(Path.Combine(root, "runtime", "node.exe")) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        psi.ArgumentList.Add(Path.Combine(root, "native", "launcher.mjs")); psi.ArgumentList.Add(command);
        psi.StandardOutputEncoding = System.Text.Encoding.UTF8;
        psi.StandardErrorEncoding = System.Text.Encoding.UTF8;
        foreach (var key in psi.Environment.Keys.Where(k => k.StartsWith("NODE_", StringComparison.OrdinalIgnoreCase) || k.StartsWith("PG", StringComparison.OrdinalIgnoreCase) || k.Equals("FARMI_PG_BIN", StringComparison.OrdinalIgnoreCase)).ToArray()) psi.Environment.Remove(key);
        var bundledPg = Path.Combine(root, "postgres", "bin");
        if (File.Exists(Path.Combine(bundledPg, "postgres.exe"))) psi.Environment["FARMI_PG_BIN"] = bundledPg;
        return psi;
    }
    private async Task PrepareNewInstallation()
    {
        if (preparing || (service != null && !service.HasExited)) return;
        var dataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DIFARMAS-FarmiNativePilot-v1");
        if (Directory.Exists(dataRoot) || File.Exists(dataRoot)) { StartService(); return; }
        if (MessageBox.Show("Se creará una base nueva de Farmi Native y un administrador local. No se importarán datos existentes. ¿Continuar?", "Primera instalación", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
        preparing = true; setup.Enabled = false; retry.Enabled = false; open.Enabled = false;
        status.Text = "Preparando PostgreSQL y módulos de Farmi. Mantén esta ventana abierta.";
        bool completed = false;
        try
        {
            using var child = new Process { StartInfo = LocalProcess("desktop-setup") };
            if (!child.Start()) throw new InvalidOperationException();
            var outputTask = child.StandardOutput.ReadToEndAsync();
            var errorTask = child.StandardError.ReadToEndAsync();
            await child.WaitForExitAsync();
            string output = await outputTask; await errorTask;
            if (child.ExitCode != 0) throw new InvalidOperationException();
            var password = System.Text.RegularExpressions.Regex.Match(output, @"(?m)^Contraseña generada: (Fl![A-Za-z0-9_-]{24}9)\r?$");
            if (!password.Success) throw new InvalidOperationException();
            using var dialog = new Form { Text = "Administrador local", StartPosition = FormStartPosition.CenterParent, ClientSize = new Size(460, 180), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, ControlBox = false };
            var label = new Label { Text = "Usuario: admin-local\nGuarda esta contraseña en un lugar seguro. Solo se muestra ahora.", Dock = DockStyle.Top, Height = 66, Padding = new Padding(12) };
            var secret = new TextBox { Text = password.Groups[1].Value, ReadOnly = true, Dock = DockStyle.Top, Margin = new Padding(12) };
            var done = new Button { Text = "He guardado la contraseña", Dock = DockStyle.Bottom, Height = 45, DialogResult = DialogResult.OK };
            dialog.Controls.Add(secret); dialog.Controls.Add(label); dialog.Controls.Add(done); dialog.AcceptButton = done;
            dialog.ShowDialog(this); secret.Clear();
            completed = true;
        }
        catch
        {
            status.Text = "La preparación no se confirmó. Conserva los archivos y revisa la instalación; no se repetirá automáticamente.";
        }
        finally { preparing = false; setup.Visible = false; retry.Enabled = true; }
        if (completed) StartService();
        else if (!Directory.Exists(dataRoot) && !File.Exists(dataRoot)) { setup.Visible = true; setup.Enabled = true; }
    }

    private void OpenBrowser()
    {
        if (!ready || service == null || service.HasExited) return;
        try { Process.Start(new ProcessStartInfo(Url) { UseShellExecute = true }); }
        catch { status.Text = "Farmi está disponible. Abre http://127.0.0.1:56433/ en tu navegador."; }
    }
    private void StopOwnedService()
    {
        var child = service; service = null; ready = false;
        if (child == null) return;
        try
        {
            // Stop only our HTTP Node process. Never kill its process tree or PostgreSQL.
            if (!child.HasExited) { child.Kill(entireProcessTree: false); child.WaitForExit(5000); }
        }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
        finally { child.Dispose(); }
    }
}
