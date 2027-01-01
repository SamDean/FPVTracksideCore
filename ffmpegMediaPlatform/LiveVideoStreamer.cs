using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Threading;
using ImageServer;
using Microsoft.Xna.Framework.Graphics;
using Tools;

namespace FfmpegMediaPlatform
{
    /// <summary>
    /// Sends cameras to browsers while someone is watching. Each camera has its own thread that
    /// always encodes the newest frame, so a busy PC drops frames instead of falling behind.
    /// </summary>
    public sealed class LiveVideoStreamer : ILiveVideo
    {
        // Browsers ask for the video list every few seconds while a page shows video.
        private static readonly TimeSpan keepAlive = TimeSpan.FromSeconds(15);

        private readonly LiveVideoServer server;
        private readonly Dictionary<FrameSource, Camera> cameras = new Dictionary<FrameSource, Camera>();
        private DateTime wantedUntil;
        private bool disposed;

        public bool OnNetwork { get { return server.OnNetwork; } set { server.OnNetwork = value; } }

        public int WebRtcPort { get { return server.WebRtcPort; } }

        public LiveVideoStreamer(LiveVideoServer server)
        {
            this.server = server;
            FrameSource.FrameCaptured += OnFrameCaptured;
        }

        public void Want(IEnumerable<FrameSource> sources)
        {
            lock (cameras)
            {
                if (disposed)
                    return;
                wantedUntil = DateTime.UtcNow + keepAlive;
                HashSet<FrameSource> wanted = new HashSet<FrameSource>(sources);
                StopWhere(source => !wanted.Contains(source));
                foreach (FrameSource source in wanted.Where(s => !cameras.ContainsKey(s)))
                    cameras.Add(source, new Camera(source, server));
            }
        }

        public string PathOf(FrameSource source)
        {
            lock (cameras)
                return cameras.TryGetValue(source, out Camera camera) ? camera.Path : null;
        }

        public bool IsWatched(FrameSource source)
        {
            lock (cameras)
            {
                if (DateTime.UtcNow > wantedUntil)
                    StopWhere(s => true);
                return cameras.ContainsKey(source);
            }
        }

        private void StopWhere(Func<FrameSource, bool> match)
        {
            foreach (FrameSource source in cameras.Keys.Where(match).ToArray())
            {
                cameras[source].Stop();
                cameras.Remove(source);
            }
        }

        private void OnFrameCaptured(FrameSource source, IntPtr pixels, int length)
        {
            Camera camera;
            lock (cameras)
            {
                if (!cameras.TryGetValue(source, out camera))
                    return;
            }
            camera.Offer(pixels, length);
        }

        public void Dispose()
        {
            FrameSource.FrameCaptured -= OnFrameCaptured;
            lock (cameras)
            {
                disposed = true;
                StopWhere(source => true);
            }
            server.Dispose();
        }

        private sealed class Frame
        {
            public byte[] Pixels;
            public int Width;
            public int Height;
            public bool Rgba;
            public TimeSpan Time;
        }

        private sealed class Camera
        {
            private const int MaxHeight = 720;
            private static readonly TimeSpan retryDelay = TimeSpan.FromSeconds(3);

            private readonly FrameSource source;
            private readonly LiveVideoServer server;
            private readonly Stopwatch clock = Stopwatch.StartNew();
            private readonly object locker = new object();
            private Frame waiting;
            private Frame spare;
            private bool stopped;

            public string Path { get; private set; }

            public Camera(FrameSource source, LiveVideoServer server)
            {
                this.source = source;
                this.server = server;
                // Only GET /video gives this out, so other websites can't guess it.
                Path = "camera-" + Guid.NewGuid().ToString("N");
                new Thread(Run) { Name = "Live video " + source.VideoConfig.DeviceName, IsBackground = true }.Start();
            }

            // On the capture thread: copy and leave.
            public unsafe void Offer(IntPtr pixels, int length)
            {
                int width = source.FrameWidth;
                int height = source.FrameHeight;
                int size = width * height * 4;
                if (pixels == IntPtr.Zero || size <= 0 || length < size)
                    return;

                Frame frame;
                lock (locker)
                {
                    if (stopped)
                        return;
                    frame = spare ?? new Frame();
                    spare = null;
                }
                if (frame.Pixels == null || frame.Pixels.Length != size)
                    frame.Pixels = new byte[size];
                new ReadOnlySpan<byte>((void*)pixels, size).CopyTo(frame.Pixels);
                frame.Width = width;
                frame.Height = height;
                frame.Rgba = source.FrameFormat == SurfaceFormat.Color;
                frame.Time = clock.Elapsed;

                lock (locker)
                {
                    if (waiting != null)
                        spare = waiting;
                    waiting = frame;
                    Monitor.Pulse(locker);
                }
            }

            public void Stop()
            {
                lock (locker)
                {
                    stopped = true;
                    Monitor.Pulse(locker);
                }
            }

            private void Run()
            {
                while (!Stopped())
                {
                    try
                    {
                        if (server.EnsureRunning())
                            Stream();
                    }
                    catch (Exception e)
                    {
                        // Live video must never take a race down with it.
                        Logger.VideoLog.LogException(this, e);
                    }
                    lock (locker)
                    {
                        if (!stopped)
                            Monitor.Wait(locker, retryDelay);
                    }
                }
            }

            private bool Stopped()
            {
                lock (locker)
                    return stopped;
            }

            private Frame Take()
            {
                lock (locker)
                {
                    while (waiting == null && !stopped)
                        Monitor.Wait(locker);
                    Frame frame = waiting;
                    waiting = null;
                    return stopped ? null : frame;
                }
            }

            private unsafe void Stream()
            {
                Frame frame = Take();
                if (frame == null)
                    return;

                int sourceWidth = frame.Width;
                int sourceHeight = frame.Height;
                // Cameras carrying several pilots keep their full size: each pilot only gets a part of it.
                int height = source.VideoConfig.VideoBounds.Length > 1 ? sourceHeight : Math.Min(MaxHeight, sourceHeight);
                int width = (int)Math.Round(sourceWidth * (height / (double)sourceHeight));
                float rate = source.VideoConfig.VideoMode?.FrameRate ?? 0;
                if (rate < 1 || rate > 120)
                    rate = 30;

                using (LiveVideoEncoder encoder = LiveVideoEncoder.Open(server.PublishUrl(Path), width, height, rate))
                {
                    Logger.VideoLog.Log(this, "Live video for " + source.VideoConfig.DeviceName + ": " + encoder.EncoderName + " " + encoder.Width + "x" + encoder.Height);
                    while (frame != null && frame.Width == sourceWidth && frame.Height == sourceHeight)
                    {
                        bool flip = source.VideoConfig.Flipped && !source.AppliesUserFlipMirror;
                        // Despite the name, TopDown sources store the bottom row first. See FrameNode.Flip.
                        bool bottomUp = (source.Direction == FrameSource.Directions.TopDown) != flip;
                        fixed (byte* pixels = frame.Pixels)
                            encoder.Encode((IntPtr)pixels, frame.Width, frame.Height, frame.Rgba, bottomUp, frame.Time);

                        lock (locker)
                            spare ??= frame;
                        frame = Take();
                    }
                }
            }
        }
    }
}
