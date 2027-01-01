using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using Tools;
using Webb;
using Webb.Api;

namespace UI
{
    // Opens the web server to the venue's network. Windows refuses that to ordinary programs until
    // an administrator allows it once, so the first time it puts up its own permission question.
    public class NetworkSharing : INetworkSharing
    {
        private const int CancelledByUser = 1223;

        private readonly EventWebServer server;
        private volatile bool asking;
        private volatile string problem;

        public bool Shared { get { return server.OnNetwork; } }
        public bool Asking { get { return asking; } }
        public string Problem { get { return problem; } }
        public int Port { get { return new Uri(server.Url).Port; } }

        public NetworkSharing(EventWebServer server)
        {
            this.server = server;
        }

        // Applies the settings to a server that hasn't started.
        public static void Attach(EventWebServer server)
        {
            SetThisMachineOnly(server, !ApplicationProfileSettings.Instance.HTTPServer);
            server.RestApi.RemoteRaceControl = ApplicationProfileSettings.Instance.HTTPServerRaceControl;
            server.RestApi.Sharing = new NetworkSharing(server);
        }

        private static void SetThisMachineOnly(EventWebServer server, bool only)
        {
            server.ThisMachineOnly = only;
            if (ImageServer.VideoFrameWorks.LiveVideo != null)
                ImageServer.VideoFrameWorks.LiveVideo.OnNetwork = !only;
        }

        public void Share(bool on)
        {
            if (asking)
                return;
            asking = true;
            problem = null;
            Task.Run(async () =>
            {
                try
                {
                    // Let the answer to this request go out before its connection closes.
                    await Task.Delay(300);
                    await Apply(on);
                    if (on && !server.OnNetwork && RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                    {
                        AskWindows(Port);
                        await Apply(on);
                    }
                    if (on && !server.OnNetwork)
                        problem = "The network port couldn't be opened. Another program may be using it.";
                    Save(on && server.OnNetwork);
                }
                catch (Win32Exception e) when (e.NativeErrorCode == CancelledByUser)
                {
                    problem = "Windows needs permission before other devices can connect, and it was refused.";
                    Save(false);
                }
                catch (Exception e)
                {
                    Logger.HTTP.LogException(this, e);
                    problem = e.Message;
                    Save(false);
                }
                finally
                {
                    asking = false;
                }
            });
        }

        private async Task Apply(bool on)
        {
            SetThisMachineOnly(server, !on);
            server.Relisten();
            await Task.Delay(200);
            for (int i = 0; i < 80 && !server.Listening; i++)
                await Task.Delay(100);
        }

        private void Save(bool on)
        {
            SetThisMachineOnly(server, !on);
            server.RestApi.RemoteRaceControl = on;
            ApplicationProfileSettings.Instance.HTTPServer = on;
            ApplicationProfileSettings.Instance.HTTPServerRaceControl = on;
            ApplicationProfileSettings.Write();
        }

        [System.Runtime.Versioning.SupportedOSPlatform("windows")]
        private static void AskWindows(int port)
        {
            string video = Path.Combine(AppContext.BaseDirectory, "mediamtx", "mediamtx.exe");
            // Full paths: this runs as administrator, so nothing may be picked up from the app's folder.
            string system = Environment.SystemDirectory;
            string account = System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
            ProcessStartInfo start = new ProcessStartInfo(Path.Combine(system, "cmd.exe"), "/d /c " + WindowsCommands(Path.Combine(system, "netsh.exe"), port, account, video))
            {
                WorkingDirectory = system,
                UseShellExecute = true,
                Verb = "runas",
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            using (Process process = Process.Start(start))
                process?.WaitForExit();
        }

        // Lets this account open the port, and lets devices on the same network reach it and the video
        // server. Rules are replaced, so asking twice leaves one of each.
        public static string WindowsCommands(string netsh, int port, string account, string videoServer)
        {
            const string rule = "FPVTrackside";
            return string.Join(" & ", new[]
            {
                netsh + " http delete urlacl url=http://+:" + port + "/",
                netsh + " http add urlacl url=http://+:" + port + "/ sddl=D:(A;;GX;;;" + account + ")",
                netsh + " advfirewall firewall delete rule name=\"" + rule + "\"",
                netsh + " advfirewall firewall add rule name=\"" + rule + "\" dir=in action=allow protocol=TCP localport=" + port + " remoteip=localsubnet",
                netsh + " advfirewall firewall delete rule name=\"" + rule + " video\"",
                netsh + " advfirewall firewall add rule name=\"" + rule + " video\" dir=in action=allow program=\"" + videoServer + "\" remoteip=localsubnet",
            });
        }
    }
}
