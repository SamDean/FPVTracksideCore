using ExternalData;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Tools;
using Webb;
using Webb.Arena;

namespace UI
{
    // Opens the arena (the browser UI) in a window of its own: Chrome or Edge without tabs or an
    // address bar when the PC has one, otherwise a tab in the default browser.
    public static class ArenaWindow
    {
        private static bool opened;

        public static bool Wanted { get { return ApplicationProfileSettings.Instance.OpenArena && ArenaUi.IsBuilt; } }

        // At start-up. Once per run, so changing events doesn't open another.
        public static void OpenOnce(EventWebServer server)
        {
            if (opened || !Wanted)
                return;
            opened = true;
            Open(server);
        }

        public static void Open(EventWebServer server)
        {
            Task.Run(async () =>
            {
                for (int i = 0; i < 100 && !server.Listening; i++)
                    await Task.Delay(100);
                string url = server.Url.TrimEnd('/') + "/" + ArenaUi.Prefix + "/";
                try
                {
                    if (!server.Listening)
                        Logger.UI.Log(typeof(ArenaWindow), "Not opening the arena: the web server didn't start", null, Logger.LogType.Error);
                    else if (!OpenApp(Browsers(), url))
                        DataTools.StartBrowser(url);
                }
                catch (Exception e)
                {
                    // The old window is still there to use.
                    Logger.UI.LogException(typeof(ArenaWindow), e);
                }
            });
        }

        private static bool OpenApp(IEnumerable<string> browsers, string url)
        {
            foreach (string browser in browsers.Where(File.Exists))
            {
                try
                {
                    ProcessStartInfo start = new ProcessStartInfo(browser) { UseShellExecute = false };
                    foreach (string argument in Arguments(url, IOTools.ResolveFromWorkingDirectory("arena-window")))
                        start.ArgumentList.Add(argument);
                    Process.Start(start)?.Dispose();
                    return true;
                }
                catch (System.ComponentModel.Win32Exception e)
                {
                    Logger.UI.LogException(typeof(ArenaWindow), e);
                }
            }
            return false;
        }

        // Its own profile keeps it a separate window, with none of the user's extensions.
        public static string[] Arguments(string url, string profile)
        {
            return new[] { "--app=" + url, "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--start-maximized" };
        }

        private static IEnumerable<string> Browsers()
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                string[] roots = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData }
                    .Select(Environment.GetFolderPath).ToArray();
                return new[] { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" }
                    .SelectMany(browser => roots.Select(root => Path.Combine(root, browser)));
            }
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
                return new[] { "Google Chrome", "Microsoft Edge", "Chromium" }.Select(name => "/Applications/" + name + ".app/Contents/MacOS/" + name);

            string[] folders = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(':', StringSplitOptions.RemoveEmptyEntries);
            return new[] { "google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge" }
                .SelectMany(name => folders.Select(folder => Path.Combine(folder, name)));
        }
    }
}
