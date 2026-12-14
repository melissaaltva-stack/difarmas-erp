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
    private Process? service;
    private bool ready;
    private bool closing;
    private const string Url = "http://127.0.0.1:56433/";

    public LauncherForm()
    {
        Text = "Farmi Native · DIFARMÁS";
        ClientSize = new Size(480, 195);
        MinimumSize = new Size(460, 230);
        StartPosition = FormStartPosition.CenterScreen;
        Font = new Font("Segoe UI", 10F);
        var heading = new Label { Text = "Farmi Native", Dock = DockStyle.Top, Height = 49, TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 19F, FontStyle.Bold), ForeColor = Color.FromArgb(18, 68, 60) };
        var buttons = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 51, FlowDirection = FlowDirection.LeftToRight, Padding = new Padding(12, 8, 12, 8) };
        buttons.Controls.Add(open); buttons.Controls.Add(retry);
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
        FormClosing += (_, _) => { closing = true; StopOwnedService(); };
    }
    private void OnUi(Action action)
    {
        if (closing || IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(action); } catch (InvalidOperationException) { }
    }
    private void StartService()
    {
        if (service != null && !service.HasExited) return;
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
            status.Text = "Primera instalación: prepara la base local y crea tu administrador desde la carpeta de Farmi.";
            retry.Enabled = true;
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
            var psi = new ProcessStartInfo(node) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            psi.ArgumentList.Add(launcher); psi.ArgumentList.Add("desktop-run");
            foreach (var key in psi.Environment.Keys.Where(k => k.StartsWith("NODE_", StringComparison.OrdinalIgnoreCase) || k.StartsWith("PG", StringComparison.OrdinalIgnoreCase) || k.Equals("FARMI_PG_BIN", StringComparison.OrdinalIgnoreCase)).ToArray()) psi.Environment.Remove(key);
            var bundledPg = Path.Combine(root, "postgres", "bin");
            if (File.Exists(Path.Combine(bundledPg, "postgres.exe"))) psi.Environment["FARMI_PG_BIN"] = bundledPg;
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
