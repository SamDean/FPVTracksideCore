using DB;
using DB.JSON;
using Newtonsoft.Json;
using RaceLib;
using Sound;
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Reflection.Metadata;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web;
using Tools;

namespace Webb
{
    public class EventWebServer : IDisposable
    {
        // Null on the event selection screen.
        private EventManager eventManager;
        private SoundManager soundManager;
        private IRaceControl raceControl;

        private Thread thread;
        private volatile bool running;
        public bool Running => running;

        // False while running but unable to open the port, e.g. something else is using it.
        public bool Listening => running && listener != null;

        // Every request, on the listener thread. Status displays flash on it.
        public event Action OnRequest;

        private volatile HttpListener listener;
        private readonly object listenerLock = new object();
        private CancellationTokenSource stopping;

        // Requests are answered one at a time, but received and sent at each device's own pace, so a
        // phone with a bad connection doesn't keep the others waiting.
        private const int MaxBody = 16 * 1024 * 1024;
        private readonly SemaphoreSlim answering = new SemaphoreSlim(1, 1);
        private readonly ConcurrentDictionary<HttpListenerContext, bool> busy = new ConcurrentDictionary<HttpListenerContext, bool>();

        public string Url { get; set; }

        public FileInfo CSSStyleSheet { get; private set; }

        // The only working directory folders served; the rest holds logins and settings.
        private static readonly string[] publicFolders = { "httpfiles", "img" };

        private bool localOnly;

        // Set before starting. When true, other devices can't connect at all.
        public bool ThisMachineOnly { get; set; }

        // Other devices can connect: allowed, and the operating system agreed.
        public bool OnNetwork { get { return Listening && !localOnly; } }

        // Opens the port again after ThisMachineOnly changes. The listener thread does the rest.
        public void Relisten()
        {
            Changes?.Close();
            listener?.Abort();
        }

        private string eventStorageLocation;

        public ToolColor[] ChannelColors { get; private set; }

        // The REST API under /api/v1 (see documentation/REST_API.md).
        public Api.RestApi RestApi { get; private set; }

        // Null on the event selection screen.
        public Api.ChangeFeed Changes { get; private set; }

        // invokeOnUIThread runs an action on the app's UI/game-loop thread. The
        // REST API runs every call through it, because RaceLib isn't safe to
        // touch from the web server's thread. Without one (tests, tools) calls
        // run inline.
        public EventWebServer(EventManager eventManager, SoundManager soundManager, IRaceControl raceControl, IEnumerable<Tools.ToolColor> channelColors, string eventStorageLocation = null, Action<Action> invokeOnUIThread = null, IAppControl appControl = null)
            : this(eventStorageLocation, channelColors)
        {
            this.eventManager = eventManager;
            this.soundManager = soundManager;
            this.raceControl = raceControl;
            Changes = new Api.ChangeFeed(eventManager);
            RestApi = new Api.RestApi(eventManager, raceControl, invokeOnUIThread,
                () => eventManager.EventId == Guid.Empty ? null : Path.Combine(EventsPath(), eventManager.EventId.ToString()), appControl, soundManager) { Answering = answering };
        }

        // For the event selection screen: no event is open, so the API can only
        // list and open events, and manage web users.
        public EventWebServer(string eventStorageLocation, Action<Action> invokeOnUIThread, IEventOpener eventOpener)
            : this(eventStorageLocation, new ToolColor[0])
        {
            RestApi = new Api.RestApi(invokeOnUIThread, eventOpener) { Answering = answering };
        }

        private EventWebServer(string eventStorageLocation, IEnumerable<ToolColor> channelColors)
        {
            CSSStyleSheet = new FileInfo(IOTools.ResolveFromWorkingDirectory("httpfiles", "style.css"));
            this.eventStorageLocation = eventStorageLocation;
            Url = "http://localhost:8080/";

            if (!CSSStyleSheet.Exists)
            {
                // Only somewhere for people to put their own styles, so carry on without it.
                try
                {
                    FileStream fileStream = CSSStyleSheet.Create();
                    fileStream.Dispose();
                }
                catch (Exception ex)
                {
                    Logger.HTTP.LogException(this, ex);
                }
            }

            ChannelColors = channelColors.ToArray();
        }

        public void Dispose() 
        {
            Stop();
            Changes?.Dispose();
            RestApi?.Dispose();
        }

        // The event storage location (passed in the constructor), falling back to
        // the working directory's events folder; always absolute.
        private string EventsPath()
        {
            string eventsPath = eventStorageLocation;
            if (string.IsNullOrEmpty(eventsPath))
            {
                eventsPath = Path.Combine(IOTools.WorkingDirectory?.FullName ?? "", "events");
            }
            else if (!Path.IsPathRooted(eventsPath))
            {
                eventsPath = Path.Combine(IOTools.WorkingDirectory?.FullName ?? "", eventsPath);
            }
            return eventsPath;
        }

        public bool Start()
        {
            try
            {
                // Stop any previous thread first: Stop clears running, which would end the new one straight away
                if (thread != null)
                {
                    Stop();
                }

                stopping = new CancellationTokenSource();
                RestApi.Stopping = stopping.Token;
                running = true;
                thread = new Thread(Run);

                thread.Name = "Webb Thread";
                thread.Start();

                return true;
            }
            catch
            {
                return false;
            }


        }

        private void Run()
        {
            while (Running)
            {
                HttpListener current = listener;
                if (current == null)
                {
                    try
                    {
                        current = CreateListener();
                    }
                    catch (Exception ex)
                    {
                        // Something else has the port, e.g. another FPVTrackside. Try again later.
                        Logger.HTTP.LogException(this, ex);
                        stopping.Token.WaitHandle.WaitOne(TimeSpan.FromSeconds(5));
                        continue;
                    }

                    // Stop may have been called while the listener was starting.
                    lock (listenerLock)
                    {
                        if (!running)
                        {
                            current.Abort();
                            return;
                        }
                        listener = current;
                        Changes?.Open();
                    }
                }

                HttpListenerContext context;
                try
                {
                    context = current.GetContext();
                }
                catch (Exception ex)
                {
                    if (running)
                        Logger.HTTP.LogException(this, ex);
                    current.Abort();
                    listener = null;
                    continue;
                }

                OnRequest?.Invoke();
                Task.Run(() => Serve(context));
            }
        }

        private async Task Serve(HttpListenerContext context)
        {
            // One bad request (a client that hung up, a framework-rejected
            // request such as a POST without Content-Length, a handler bug)
            // must not tear down the listener for everyone else.
            busy[context] = true;
            try
            {
                await HandleRequest(context);
            }
            catch (HttpListenerException ex)
            {
                Logger.HTTP.Log(this, "A device left before it had its answer: " + ex.Message);
                context.Response.Abort();
            }
            catch (Exception ex)
            {
                if (running)
                    Logger.HTTP.LogException(this, ex);
                try { context.Response.Abort(); } catch { }
            }
            finally
            {
                busy.TryRemove(context, out _);
            }
        }

        // Null when it's too long.
        private static async Task<string> ReadBody(HttpListenerRequest request)
        {
            if (request.ContentLength64 > MaxBody)
                return null;
            using (MemoryStream body = new MemoryStream())
            {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = await request.InputStream.ReadAsync(buffer, 0, buffer.Length)) > 0)
                {
                    if (body.Length + read > MaxBody)
                        return null;
                    body.Write(buffer, 0, read);
                }
                body.Position = 0;
                using (StreamReader reader = new StreamReader(body, Encoding.UTF8))
                    return reader.ReadToEnd();
            }
        }

        private HttpListener CreateListener()
        {
            HttpListener listener;
            localOnly = ThisMachineOnly;
            if (ThisMachineOnly)
            {
                listener = new HttpListener();
                listener.Prefixes.Add(Url);
                listener.Start();
                Logger.HTTP.Log(this, "Listening on " + listener.Prefixes.FirstOrDefault());
                return listener;
            }

            try
            {
                // Try open all interfaces first
                listener = new HttpListener();
                listener.Prefixes.Add(Url.Replace("localhost", "+"));
                listener.Start();
                Logger.HTTP.Log(this, "Listening on " + listener.Prefixes.FirstOrDefault());
            }
            catch (Exception ex)
            {
                localOnly = true;
                Logger.HTTP.LogException(this, ex);

                // just open localhost
                listener = new HttpListener();
                listener.Prefixes.Add(Url);
                listener.Start();
                Logger.HTTP.Log(this, "Listening on " + listener.Prefixes.FirstOrDefault());
            }
            return listener;
        }

        private async Task HandleRequest(HttpListenerContext context)
        {
            long arrived = Stopwatch.GetTimestamp();
            HttpListenerResponse response = context.Response;

            // Windows picks a listener by the Host header and accepts on every address, so a
            // "localhost" one still answers other devices that claim to have asked for localhost.
            if (ThisMachineOnly && !Api.ApiAuth.IsLocal(context))
            {
                response.Abort();
                return;
            }

            if (context.Request.HttpMethod == "OPTIONS")
            {
                response.AddHeader("Access-Control-Allow-Headers", "Content-Type, Accept, X-Requested-With, Authorization, X-Api-Token");
                response.AddHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE");
                response.AddHeader("Access-Control-Max-Age", "1728000");
            }
            // Other sites may read public results, but only once the server has been opened to the network.
            if (!ThisMachineOnly)
                response.AppendHeader("Access-Control-Allow-Origin", "*");

            if (Changes != null && Changes.TryKeep(context))
                return;

            string body = await ReadBody(context.Request);
            byte[] buffer = new byte[0];
            if (body == null)
            {
                response.StatusCode = 413;
                response.KeepAlive = false;
            }
            else
            {
                await answering.WaitAsync();
                try
                {
                    if (!running)
                    {
                        response.Abort();
                        return;
                    }
                    buffer = Response(context, body, arrived);
                }
                finally
                {
                    answering.Release();
                }
            }
            // Get a response stream and write the response to it.
            response.ContentLength64 = buffer.Length;
            System.IO.Stream output = response.OutputStream;
            await output.WriteAsync(buffer, 0, buffer.Length);
            // You must close the output stream.
            output.Close();
        }

        private static readonly string[] controlPages = { Arena.ArenaUi.Prefix, Seeder.SeederUi.Prefix, "api" };

        private byte[] Response(HttpListenerContext context, string requestBody, long arrived)
        {
            string path = Uri.UnescapeDataString(context.Request.Url.AbsolutePath);
            string[] requestPath = path.Split('/').Where(s => !string.IsNullOrEmpty(s)).ToArray();

            if (context.Request.HttpMethod == "OPTIONS")
            {
                // CORS preflight: the headers were added in HandleRequest.
                context.Response.StatusCode = 204;
                return new byte[0];
            }

            // These pages can change things, and this PC doesn't have to sign in, so another website
            // mustn't be able to hide them in a frame and borrow someone's click.
            if (requestPath.Length > 0 && controlPages.Contains(requestPath[0], StringComparer.OrdinalIgnoreCase))
            {
                context.Response.AddHeader("X-Frame-Options", "SAMEORIGIN");
                context.Response.AddHeader("Content-Security-Policy", "frame-ancestors 'self'");
            }

            byte[] apiResponse;
            if (RestApi.TryHandle(context, requestPath, requestBody, arrived, out apiResponse))
            {
                return apiResponse;
            }

            byte[] seederPage;
            if (Seeder.SeederUi.TryHandle(context, requestPath, out seederPage))
            {
                return seederPage;
            }

            byte[] pilotPhoto;
            if (PilotPhotos.TryHandle(context, requestPath, eventManager, out pilotPhoto))
            {
                return pilotPhoto;
            }

            byte[] arenaPage;
            if (Arena.ArenaUi.TryHandle(context, requestPath, out arenaPage))
            {
                return arenaPage;
            }

            if (requestPath.Length > 0)
            {
                string action = requestPath[0];
                string[] parameters = requestPath.Skip(1).ToArray();

                string content = "";
                // Get the event storage location (passed in constructor or fall back to working directory)
                string eventsPath = EventsPath();
                DirectoryInfo eventRoot = new DirectoryInfo(Path.Combine(eventsPath, (eventManager?.Event?.ID ?? Guid.Empty).ToString()));
                switch (action)
                {
                    case "current":
                        // The operator's currently-selected race (RaceManager.CurrentRace),
                        // so an external dashboard/agent can show the cued heat before it
                        // starts — even when races are run out of order. Surfaced while the
                        // race is still live (un-run or running); an already-finished race
                        // returns null so reviewing past results doesn't move "current".
                        {
                            RaceLib.Race cur = eventManager?.RaceManager.CurrentRace;
                            Guid? curId = (cur != null && !cur.Ended) ? (Guid?)cur.ID : null;
                            context.Response.ContentType = "application/json";
                            return Encoding.UTF8.GetBytes(JsonConvert.SerializeObject(new { CurrentRace = curId }));
                        }

                    case "events":
                        // Build the full path: replace "events" prefix with the actual event storage location
                        string[] pathWithoutEvents = requestPath.Skip(1).ToArray(); // Remove "events" from the path
                        string target = eventsPath;
                        if (pathWithoutEvents.Length > 0)
                        {
                            target = Guid.TryParse(pathWithoutEvents[0], out _)
                                ? ResolveInside(Path.Combine(eventsPath, pathWithoutEvents[0]), pathWithoutEvents.Skip(1))
                                : null;
                            if (target == null)
                                return new byte[0];
                        }

#if DEBUG
                        Logger.HTTP.Log(this, "Request: " + path + " -> Target: " + target + " (EventsPath: " + eventsPath + ")");
#endif

                        if (target == eventsPath || string.IsNullOrEmpty(target))
                            target = eventRoot.FullName;

                        if (target.Contains("."))
                        {
                            if (File.Exists(target))
                            {
                                // Set content type for JSON files
                                if (target.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
                                {
                                    context.Response.ContentType = "application/json";
                                }
#if DEBUG
                                Logger.HTTP.Log(this, "Serving file: " + target);
#endif
                                return File.ReadAllBytes(target);
                            }
#if DEBUG
                            Logger.HTTP.Log(this, "File not found: " + target);
#endif
                            return new byte[0];
                        }
                        else
                        {
                            DirectoryInfo di = new DirectoryInfo(target);
                            if (eventRoot.Exists && di.Exists)
                            {
                                content += ListDirectory(eventRoot, di);
                            }
                        }
                        break;
                }
            }
            else
            {
                requestPath = new string[] { "httpfiles", "index.html" };
            }


            string indexPath = IOTools.ResolveFromWorkingDirectory("httpfiles", "index.html");
            // Anything else is a page name (/Lap Records), which index.html handles.
            if (!publicFolders.Contains(requestPath[0], StringComparer.OrdinalIgnoreCase))
                requestPath = new string[] { "httpfiles", "index.html" };

            FileInfo file = new FileInfo(ResolveInside(IOTools.ResolveFromWorkingDirectory(requestPath[0]), requestPath.Skip(1)) ?? indexPath);

#if DEBUG
            // Deliberately left relative to the current directory: this walks up out of the
            // build output into the source tree, so it must not be resolved against
            // WorkingDirectory.
            string[] basehttpFilesDir = new string[] { "..", "..", "..", "..", "..", "..", "..","FPVTracksideCore","Webb" };

            string combined = ResolveInside(Path.Combine(Path.Combine(basehttpFilesDir), requestPath[0]), requestPath.Skip(1));
            if (combined != null && File.Exists(combined))
            {
                file = new FileInfo(combined);
            }
#endif

            if (eventManager == null && (!file.Exists || file.Name == "index.html"))
            {
                // Reloads, so a screen left on this page picks up the event once it opens.
                context.Response.ContentType = "text/html";
                return Encoding.ASCII.GetBytes("<!DOCTYPE html><html><head><title>FPVTrackside</title><meta http-equiv=\"refresh\" content=\"5\"><link rel=\"stylesheet\" href=\"/httpfiles/style.css\"></head><body><div class=\"content\"><h1>No event is open</h1></div></body></html>");
            }

            if (!file.Exists)
            {
                file = new FileInfo(indexPath);
                if (!file.Exists)
                {
                    return new byte[0];
                }
            }

            HttpListenerResponse response = context.Response;
            switch (file.Extension)
            {
                case ".html":
                case ".htm":
                    response.ContentType = "text/html";
                    break;
                case ".json":
                    response.ContentType = "text/json";
                    break;
            }

            if (file.Name == "index.html")
            {
                string text = File.ReadAllText(file.FullName);

                string replaced = text.Replace("%eventDirectory%", "events/" + eventManager.EventId.ToString());

                return Encoding.ASCII.GetBytes(replaced);
            }

            return File.ReadAllBytes(file.FullName);
        }

        // Null if the path leaves root: request segments can hold "..", "\\" or a drive.
        private static string ResolveInside(string root, IEnumerable<string> segments)
        {
            try
            {
                root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));
                string target = Path.GetFullPath(Path.Combine(segments.Prepend(root).ToArray()));
                return target == root || target.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal) ? target : null;
            }
            catch (ArgumentException)
            {
                return null;
            }
        }

        private byte[] SerializeASCII<T>(IEnumerable<T> ts)
        {
            JsonSerializerSettings settings = new JsonSerializerSettings()
            {
                Formatting = Formatting.Indented,
                DateFormatString = "yyyy/MM/dd H:mm:ss.FFF"
            };

            string json = JsonConvert.SerializeObject(ts, settings);
            return Encoding.ASCII.GetBytes(json);
        }
              
        private byte[] GetHTML(HttpListenerContext context, string content)
        {
            string refreshText = "";

            int decimalPlaces = 2;
            int refresh = 60;
            bool autoScroll = false;

            string query = context.Request.Url.Query;
            if (query.StartsWith("?"))
            {
                string[] queries = query.Split('?', '&');

                foreach (string q in queries)
                {
                    string[] split = q.Split('=');
                    if (split.Length == 2)
                    {
                        string key = split[0].ToLower();
                        string value = split[1];

                        switch (key)
                        {
                            case "refresh":
                                int.TryParse(value, out refresh);
                                break;
                            case "decimalplaces":
                                int.TryParse(value, out decimalPlaces);
                                break;
                            case "autoscroll":
                                bool.TryParse(value, out autoScroll);
                                break;
                        }
                    }
                }
            }
            

            if (refresh == 0)
            {
                refreshText = "";
            }
            else
            {
                refreshText = "<meta http-equiv=\"refresh\" content=\"" + refresh + "\" >";
            }

            string output = "<html><head>" + refreshText + "</head><link rel=\"stylesheet\" href=\"/httpfiles/style.css\">";

            if (autoScroll)
                output += "<script src=\"/httpfiles/scroll.js\"></script>";
            output += "<script src=\"/httpfiles/EventManager.js\"></script>";
            output += "<script src=\"/httpfiles/Formatter.js\"></script>";

            output += "<body id=\"body\">";

            output += content;

            output += "</body></html>";
            return Encoding.ASCII.GetBytes(output);
        }

        private byte[] GetFormattedHTML(HttpListenerContext context, string content)
        {
            string output = "<div class=\"top\">";
            output += "<img src=\"/img/logo.png\">";
            output += "<div class=\"time\">" + DateTime.Now.ToString("h:mm tt").ToLower() + "</div>";
            output += "</div>";


            output += "<div class=\"content\">";
            output += "<div id=\"content\"></div>";

            output += content;


            output += "</div>";

            return GetHTML(context, output);
        }

        private string ListDirectory(DirectoryInfo docRoot, DirectoryInfo target)
        {
            string content = "";

            string name = Path.GetRelativePath(docRoot.FullName, target.FullName);
            if (name == ".")
                name = "event";

            content += "<h1>" + name + "</h2>";
            content += "<ul>";

            foreach (DirectoryInfo subDir in target.GetDirectories())
            {
                content += "<li><a href=\"" + Path.GetRelativePath(docRoot.FullName, subDir.FullName) + " \">" + subDir.Name + "</a></li>";
            }

            foreach (FileInfo filename in target.GetFiles())
            {
                content += "<li><a href=\"" + Path.GetRelativePath(docRoot.FullName, filename.FullName) + " \">" + filename.Name + "</a></li>";
            }

            content += "</ul>";
            return content;
        }

        public bool Stop()
        {
            stopping?.Cancel();
            Changes?.Close();
            lock (listenerLock)
            {
                running = false;
                // On Windows the listener can't stop while a device is still connected.
                foreach (HttpListenerContext context in busy.Keys)
                {
                    try { context.Response.Abort(); } catch (ObjectDisposedException) { }
                }
                listener?.Abort();
            }
            thread?.Join();

            // Nothing may use the event any more once this returns.
            if (answering.Wait(TimeSpan.FromSeconds(10)))
                answering.Release();
            else
                Logger.HTTP.Log(this, "A request is still being answered", null, Logger.LogType.Error);

            return true;
        }
    }
}
