using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Threading;
using Tools;

namespace FfmpegMediaPlatform
{
    /// <summary>
    /// Runs MediaMTX, which hands the encoded video to browsers over WebRTC. Anyone on the network
    /// can watch; only this PC can publish.
    /// </summary>
    public sealed class LiveVideoServer : IDisposable
    {
        private const string PublisherName = "fpvtrackside";

        private readonly string directory;
        private readonly object locker = new object();
        private Process process;
        private DateTime retryAfter;
        private volatile bool onNetwork;
        private volatile int webRtcPort;

        // Being on this PC isn't enough to publish: a web page open in its browser is too.
        private readonly string password = Convert.ToHexString(RandomNumberGenerator.GetBytes(24));

        public int RtspPort { get; private set; }
        /// <summary>0 until the server is up. Never waits, so the UI thread can read it.</summary>
        public int WebRtcPort { get { return webRtcPort; } }

        /// <summary>False keeps the video on this PC. Changing it stops the server, and the next camera to need it starts it again.</summary>
        public bool OnNetwork
        {
            get { return onNetwork; }
            set
            {
                if (onNetwork == value)
                    return;
                onNetwork = value;
                // Starting can hold the lock for seconds, and this is called from the UI.
                ThreadPool.QueueUserWorkItem(_ => Stop());
            }
        }

        public LiveVideoServer(string workingDirectory)
        {
            directory = workingDirectory;
        }

        public static string ExecutablePath
        {
            get
            {
                string name = RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? "mediamtx.exe" : "mediamtx";
                return Path.Combine(AppContext.BaseDirectory, "mediamtx", name);
            }
        }

        public string PublishUrl(string name)
        {
            return "rtsp://" + PublisherName + ":" + password + "@127.0.0.1:" + RtspPort + "/" + name;
        }

        /// <summary>Starts the server, or restarts it if it stopped. False when it can't run.</summary>
        public bool EnsureRunning()
        {
            lock (locker)
            {
                if (process != null && !process.HasExited)
                    return true;
                if (DateTime.UtcNow < retryAfter)
                    return false;
                webRtcPort = 0;
                retryAfter = DateTime.UtcNow.AddSeconds(5);

                if (!File.Exists(ExecutablePath))
                {
                    Logger.VideoLog.Log(this, "Live video is off: " + ExecutablePath + " is missing", null, Logger.LogType.Error);
                    return false;
                }

                try
                {
                    StopLeftovers();
                    RtspPort = FreePort(ProtocolType.Tcp);
                    int port = FreePort(ProtocolType.Tcp);
                    Directory.CreateDirectory(directory);
                    string config = Path.Combine(directory, "mediamtx.yml");
                    File.WriteAllText(config, Config(RtspPort, port, FreePort(ProtocolType.Udp), onNetwork));

                    // A package made on Windows doesn't say that it's a program.
                    if (!OperatingSystem.IsWindows() && (File.GetUnixFileMode(ExecutablePath) & UnixFileMode.OtherExecute) == 0)
                        File.SetUnixFileMode(ExecutablePath, File.GetUnixFileMode(ExecutablePath) | UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute);

                    process?.Dispose();
                    process = new Process
                    {
                        StartInfo = new ProcessStartInfo(ExecutablePath)
                        {
                            WorkingDirectory = directory,
                            UseShellExecute = false,
                            CreateNoWindow = true,
                            RedirectStandardOutput = true,
                            RedirectStandardError = true,
                        },
                    };
                    process.StartInfo.ArgumentList.Add(config);
                    // Not in the file, which other accounts on this PC may be able to read.
                    process.StartInfo.Environment["MTX_AUTHINTERNALUSERS_0_PASS"] = password;
                    process.OutputDataReceived += (s, e) => LogLine(e.Data);
                    process.ErrorDataReceived += (s, e) => LogLine(e.Data);
                    process.Start();
                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    if (!WaitForPort(RtspPort))
                    {
                        Logger.VideoLog.Log(this, "The live video server didn't open its port; trying again", null, Logger.LogType.Error);
                        // Otherwise it would count as running from now on.
                        if (!process.HasExited)
                            process.Kill();
                        return false;
                    }
                    webRtcPort = port;
                    return true;
                }
                catch (Exception e)
                {
                    Logger.VideoLog.LogException(this, e);
                    return false;
                }
            }
        }

        public static string Config(int rtspPort, int webRtcPort, int udpPort, bool onNetwork)
        {
            string address = onNetwork ? "" : "127.0.0.1";
            return string.Join("\n", new[]
            {
                "logLevel: warn",
                "authMethod: internal",
                "authInternalUsers:",
                "- user: " + PublisherName,
                "  ips: ['127.0.0.1', '::1']",
                "  permissions:",
                "  - action: publish",
                "- user: any",
                "  permissions:",
                "  - action: read",
                "api: no",
                "metrics: no",
                "pprof: no",
                "playback: no",
                "rtmp: no",
                "hls: no",
                "srt: no",
                "moq: no",
                "rtsp: yes",
                "rtspTransports: [tcp]",
                "rtspAddress: 127.0.0.1:" + rtspPort,
                "webrtc: yes",
                "webrtcAddress: " + address + ":" + webRtcPort,
                "webrtcLocalUDPAddress: " + address + ":" + udpPort,
                "webrtcIPsFromInterfaces: " + (onNetwork ? "yes" : "no"),
                "webrtcAdditionalHosts: [" + address + "]",
                "pathDefaults:",
                "  overridePublisher: no",
                "paths:",
                "  '~^camera-[0-9a-f]+$':",
                "",
            });
        }

        // If FPVTrackside was killed, its server is still running and holding ports.
        private void StopLeftovers()
        {
            foreach (Process other in Process.GetProcessesByName("mediamtx"))
            {
                using (other)
                {
                    try
                    {
                        if (string.Equals(other.MainModule?.FileName, ExecutablePath, StringComparison.OrdinalIgnoreCase))
                            other.Kill();
                    }
                    catch (Exception e) when (e is InvalidOperationException || e is System.ComponentModel.Win32Exception)
                    {
                        Logger.VideoLog.LogException(this, e);
                    }
                }
            }
        }

        private static int FreePort(ProtocolType protocol)
        {
            SocketType type = protocol == ProtocolType.Tcp ? SocketType.Stream : SocketType.Dgram;
            using (Socket socket = new Socket(AddressFamily.InterNetwork, type, protocol))
            {
                socket.Bind(new IPEndPoint(IPAddress.Any, 0));
                return ((IPEndPoint)socket.LocalEndPoint).Port;
            }
        }

        private bool WaitForPort(int port)
        {
            for (int i = 0; i < 50 && !process.HasExited; i++)
            {
                try
                {
                    using (TcpClient client = new TcpClient())
                    {
                        client.Connect(IPAddress.Loopback, port);
                        return true;
                    }
                }
                catch (SocketException)
                {
                    Thread.Sleep(100);
                }
            }
            return false;
        }

        private void LogLine(string line)
        {
            if (!string.IsNullOrWhiteSpace(line))
                Logger.VideoLog.Log(this, line);
        }

        public void Dispose()
        {
            Stop();
        }

        private void Stop()
        {
            lock (locker)
            {
                webRtcPort = 0;
                retryAfter = DateTime.MinValue;
                if (process == null)
                    return;
                try
                {
                    if (!process.HasExited)
                        process.Kill();
                }
                catch (InvalidOperationException e)
                {
                    Logger.VideoLog.LogException(this, e);
                }
                process.Dispose();
                process = null;
            }
        }
    }
}
