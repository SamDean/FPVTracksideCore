using RaceLib;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Tools;

namespace Webb.Api
{
    // GET /api/v1/changes: a connection that stays open and says when something about a race changed
    // (server-sent events). It never says what, so pages read it the usual way, with the usual rules.
    public class ChangeFeed : IDisposable
    {
        private const int MaxPages = 64;
        private static readonly TimeSpan keepAlive = TimeSpan.FromSeconds(15);
        // One crossing raises several events, and the last may still be saving.
        private static readonly TimeSpan settle = TimeSpan.FromMilliseconds(20);

        private class Page
        {
            public HttpListenerResponse Response;
            public Task Writing = Task.CompletedTask;
        }

        private readonly List<Page> pages = new List<Page>();
        private readonly AutoResetEvent changed = new AutoResetEvent(false);
        private bool open;
        private volatile bool disposed;

        public ChangeFeed(EventManager eventManager)
        {
            RaceManager races = eventManager.RaceManager;
            races.OnLapDetected += l => Signal();
            races.OnLapSplit += l => Signal();
            races.OnLapDisqualified += l => Signal();
            races.OnSplitDetection += d => Signal();
            races.OnDetectionDisqualified += (r, d) => Signal();
            races.OnLapsRecalculated += r => Signal();
            races.OnRaceCreated += r => Signal();
            races.OnRacePreStart += r => Signal();
            races.OnRaceStartScheduled += (r, t) => Signal();
            races.OnRaceStart += r => Signal();
            races.OnRaceResumed += r => Signal();
            races.OnRaceTimesUp += r => Signal();
            races.OnRaceEnd += r => Signal();
            races.OnRaceCancelled += (r, f) => Signal();
            races.OnRaceReset += r => Signal();
            races.OnRaceClear += r => Signal();
            races.OnRaceChanged += r => Signal();
            races.OnRaceRemoved += r => Signal();
            races.OnRacePilotsSet += r => Signal();
            races.OnChannelCrashedOut += (c, p, m) => Signal();
            races.OnChannelRecovered += (c, p) => Signal();
            races.OnPilotAdded += p => Signal();
            races.OnPilotRemoved += p => Signal();

            new Thread(Run) { Name = "Webb changes", IsBackground = true }.Start();
        }

        // Called in the middle of timing a race, so it only leaves a note.
        public void Signal()
        {
            changed.Set();
        }

        // Keeps the connection, so the caller must not answer it. False when it's for something else.
        public bool TryKeep(HttpListenerContext context)
        {
            if (context.Request.HttpMethod != "GET" || !context.Request.Url.AbsolutePath.TrimEnd('/').Equals("/" + RestApi.Prefix + "/changes", StringComparison.OrdinalIgnoreCase))
                return false;

            HttpListenerResponse response = context.Response;
            lock (pages)
            {
                if (!open || pages.Count >= MaxPages)
                {
                    response.StatusCode = 503;
                    response.Close();
                    return true;
                }
                response.ContentType = "text/event-stream";
                response.AddHeader("Cache-Control", "no-store");
                response.SendChunked = true;
                Page page = new Page { Response = response };
                pages.Add(page);
                Send(page, "data: changed\n\n");
            }
            return true;
        }

        private void Run()
        {
            while (!disposed)
            {
                bool news = changed.WaitOne(keepAlive);
                if (news)
                {
                    Thread.Sleep(settle);
                    changed.Reset();
                }
                lock (pages)
                {
                    foreach (Page page in pages.ToArray())
                        Send(page, news ? "data: changed\n\n" : ":\n\n");
                }
            }
        }

        // Never waits: a page that hasn't taken the last note is let go, and connects again if it's still there.
        private void Send(Page page, string text)
        {
            try
            {
                if (!page.Writing.IsCompletedSuccessfully)
                    throw new IOException("the page stopped listening", page.Writing.Exception);
                page.Writing = page.Response.OutputStream.WriteAsync(Encoding.UTF8.GetBytes(text)).AsTask();
            }
            catch (Exception e)
            {
                Logger.HTTP.Log(this, "Page left the change feed: " + e.Message);
                pages.Remove(page);
                page.Response.Abort();
            }
        }

        public void Open()
        {
            lock (pages)
                open = true;
        }

        // Before the listener stops: on Windows its thread can't leave while a page is still connected.
        // Pages connect again by themselves.
        public void Close()
        {
            lock (pages)
            {
                open = false;
                foreach (Page page in pages)
                    page.Response.Abort();
                pages.Clear();
            }
        }

        public void Dispose()
        {
            disposed = true;
            Close();
            changed.Set();
        }
    }
}
