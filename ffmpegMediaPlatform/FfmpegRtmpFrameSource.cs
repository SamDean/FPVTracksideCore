using ImageServer;
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;

namespace FfmpegMediaPlatform
{
    public class FfmpegRtmpFrameSource : FfmpegFrameSource, ICaptureFrameSource
    {
        private readonly bool listenMode;
        private byte[] idleFrame;
        private byte[] lastFrame;
        private DateTime lastFrameTime = DateTime.MinValue;
        private static readonly TimeSpan FrameHoldDuration = TimeSpan.FromSeconds(5);
        // A sender that lost its Wi-Fi or power says nothing, and ffmpeg listens to no other until it is started again.
        private static readonly TimeSpan SilentTooLong = TimeSpan.FromSeconds(10);

        public FfmpegRtmpFrameSource(FfmpegMediaFramework ffmpegMediaFramework, VideoConfig videoConfig)
            : base(ffmpegMediaFramework, videoConfig)
        {
            listenMode = Uri.TryCreate(videoConfig.URL ?? "", UriKind.Absolute, out Uri parsed)
                && (parsed.Host == "0.0.0.0" || parsed.Host == "127.0.0.1" || parsed.Host == "localhost");
        }

        public override bool HasPicture { get { return Connected && DateTime.UtcNow - lastFrameTime < FrameHoldDuration; } }

        public override IEnumerable<Mode> GetModes()
        {
            return new[]
            {
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 3840, Height = 2160, FrameRate = 60, Format = "rtmp", Index = 0 },
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 3840, Height = 2160, FrameRate = 30, Format = "rtmp", Index = 1 },
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 1920, Height = 1080, FrameRate = 60, Format = "rtmp", Index = 2 },
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 1920, Height = 1080, FrameRate = 30, Format = "rtmp", Index = 3 },
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 1280, Height = 720, FrameRate = 60, Format = "rtmp", Index = 4 },
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 1280, Height = 720, FrameRate = 30, Format = "rtmp", Index = 5 },
                new Mode { FrameWork = FrameWork.FFmpeg, Width = 854, Height = 480, FrameRate = 30, Format = "rtmp", Index = 6 },
            };
        }

        // Reads ffmpeg's pictures on a thread of its own. They come in over a hundred small pieces each, and
        // waiting for those one at a time from the camera's thread cost more than the video itself.
        private sealed class PictureReader
        {
            private readonly Stream stream;
            private readonly object locker = new object();
            private byte[] reading;
            private byte[] ready;
            private bool fresh;

            public bool Ended { get; private set; }

            public PictureReader(Stream stream, int size)
            {
                this.stream = stream;
                reading = new byte[size];
                ready = new byte[size];
                new Thread(Read) { Name = "RTMP pictures", IsBackground = true }.Start();
            }

            private void Read()
            {
                try
                {
                    while (true)
                    {
                        stream.ReadExactly(reading);
                        lock (locker)
                        {
                            (reading, ready) = (ready, reading);
                            fresh = true;
                            Monitor.Pulse(locker);
                        }
                    }
                }
                catch (Exception e) when (e is IOException || e is ObjectDisposedException || e is InvalidOperationException || e is OperationCanceledException)
                {
                    Tools.Logger.VideoLog.Log(this, "Stream ended: " + e.Message);
                }
                finally
                {
                    lock (locker)
                    {
                        Ended = true;
                        Monitor.Pulse(locker);
                    }
                }
            }

            // Swaps the newest picture into last. False when none came in time.
            public bool Take(ref byte[] last, int waitMs)
            {
                lock (locker)
                {
                    if (!fresh && !Ended)
                        Monitor.Wait(locker, waitMs);
                    if (!fresh)
                        return false;
                    (last, ready) = (ready, last != null && last.Length == ready.Length ? last : new byte[ready.Length]);
                    fresh = false;
                    return true;
                }
            }
        }

        protected override void Run()
        {
            PictureReader reader = null;

            while (run)
            {
                try
                {
                    if (!inited)
                    {
                        Thread.Sleep(10);
                        continue;
                    }

                    bool silent = lastFrameTime != DateTime.MinValue && DateTime.UtcNow - lastFrameTime > SilentTooLong;
                    if (process == null || (reader != null && reader.Ended) || silent)
                    {
                        // Client disconnected or ffmpeg exited — restart to listen again
                        Connected = false;
                        break;
                    }

                    reader ??= new PictureReader(process.StandardOutput.BaseStream, buffer.Length);

                    // Two pictures' time, so one that is a little late isn't taken for a gap.
                    float frameRate = VideoConfig.VideoMode?.FrameRate > 0 ? VideoConfig.VideoMode.FrameRate : 30;
                    if (reader.Take(ref lastFrame, (int)(2000 / frameRate)))
                    {
                        System.Array.Copy(lastFrame, buffer, buffer.Length);
                        lastFrameTime = DateTime.UtcNow;
                    }
                    else if (!reader.Ended)
                    {
                        ShowFallback();
                    }
                    else
                    {
                        continue;
                    }

                    ProcessCameraFrame();
                }
                catch (Exception ex)
                {
                    Tools.Logger.VideoLog.LogException(this, ex);
                    Thread.Sleep(100);
                }
            }
        }

        private void ShowFallback()
        {
            if (DateTime.UtcNow - lastFrameTime < FrameHoldDuration && lastFrame != null && lastFrame.Length == buffer.Length)
                System.Array.Copy(lastFrame, buffer, buffer.Length);
            else if (idleFrame != null && idleFrame.Length == buffer.Length)
                System.Array.Copy(idleFrame, buffer, buffer.Length);
            else
                System.Array.Clear(buffer, 0, buffer.Length);
        }

        public override bool Start()
        {
            lastFrameTime = DateTime.MinValue;
            idleFrame = LoadTestPattern(VideoConfig.VideoMode?.Width ?? 1280, VideoConfig.VideoMode?.Height ?? 720);
            return base.Start();
        }

        private byte[] LoadTestPattern(int width, int height)
        {
            string path = Tools.IOTools.ResolveFromWorkingDirectory("img", "testpattern.png");
            if (!System.IO.File.Exists(path))
                return null;

            try
            {
                string args = $"-i \"{path}\" -vf \"scale={width}:{height},format=rgba\" -vframes 1 -f rawvideo pipe:1";
                ProcessStartInfo psi = ffmpegMediaFramework.GetProcessStartInfo(args);
                psi.RedirectStandardOutput = true;

                using (Process p = new Process { StartInfo = psi })
                {
                    p.Start();
                    using (System.IO.MemoryStream ms = new System.IO.MemoryStream())
                    {
                        p.StandardOutput.BaseStream.CopyTo(ms);
                        p.WaitForExit(5000);
                        byte[] bytes = ms.ToArray();
                        if (bytes.Length == width * height * 4)
                            return bytes;
                    }
                }
            }
            catch (Exception ex)
            {
                Tools.Logger.VideoLog.LogException(this, ex);
            }

            return null;
        }

        protected override bool ScalesToMode { get { return true; } }

        protected override ProcessStartInfo GetProcessStartInfo()
        {
            string url = VideoConfig.URL;

            int width = VideoConfig.VideoMode?.Width ?? 1280;
            int height = VideoConfig.VideoMode?.Height ?? 720;

            List<string> filters = new List<string>();
            filters.Add($"scale={width}:{height}");
            if (VideoConfig.Flipped)
                filters.Add("vflip");
            if (VideoConfig.Mirrored)
                filters.Add("hflip");
            filters.Add("format=rgba");
            string filterChain = string.Join(",", filters);

            string listenArg = listenMode ? "-listen 1 " : "";

            // Before -i, or they do nothing and ffmpeg studies the stream for 5 seconds, which it then runs behind.
            string ffmpegArgs = $"-fflags nobuffer " +
                                $"-flags low_delay " +
                                $"-analyzeduration 500000 " +
                                $"-probesize 500000 " +
                                $"{listenArg}" +
                                $"-i \"{url}\" " +
                                $"-an " +
                                $"-vf \"{filterChain}\" " +
                                $"-f rawvideo pipe:1";

            Tools.Logger.VideoLog.LogDebugCall(this, $"FFMPEG RTMP {(listenMode ? "Listen" : "Connect")} Mode: {ffmpegArgs}");

            return ffmpegMediaFramework.GetProcessStartInfo(ffmpegArgs);
        }
    }
}
