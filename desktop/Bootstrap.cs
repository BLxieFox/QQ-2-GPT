using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;

internal static class Bootstrap {
    [STAThread]
    static int Main(string[] args) {
        bool smoke = args.Length == 1 && args[0] == "--smoke-test";
        try {
            string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "QQ2GPT", "versions");
            Directory.CreateDirectory(root);
            using (var resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle"))
            using (var hash = SHA256.Create()) {
                var version = BitConverter.ToString(hash.ComputeHash(resource)).Replace("-", "").Substring(0, 24);
                var dir = Path.Combine(root, version);
                if (!Directory.Exists(dir)) {
                    var stage = Path.Combine(root, Guid.NewGuid().ToString("N"));
                    resource.Position = 0;
                    using (var zip = new ZipArchive(resource, ZipArchiveMode.Read, true))
                        zip.ExtractToDirectory(stage);
                    try { Directory.Move(stage, dir); }
                    catch (IOException) { if (!Directory.Exists(dir)) throw; }
                }
                var info = new ProcessStartInfo(Path.Combine(dir, "qq2gpt_desktop.exe"), smoke ? "--smoke-test" : "");
                info.WorkingDirectory = dir;
                info.UseShellExecute = false;
                var app = Process.Start(info);
                if (!smoke) return 0;
                app.WaitForExit();
                return app.ExitCode;
            }
        } catch (Exception e) {
            if (!smoke) MessageBox.Show(e.Message, "QQ-2-GPT", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
