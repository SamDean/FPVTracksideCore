using Newtonsoft.Json.Linq;
using RaceLib;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Threading;
using System.Threading.Tasks;
using Tools;
using UI.Nodes;
using Webb;
using Xunit;

namespace UI.Tests
{
    // The database factory and working directory are process-wide.
    [CollectionDefinition("Event selector server", DisableParallelization = true)]
    public class EventSelectorServerCollection { }

    // The web server on the event selection screen, with no event open.
    [Collection("Event selector server")]
    public class EventSelectorServerTests : IDisposable
    {
        private readonly DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");
        private readonly DirectoryInfo previous = IOTools.WorkingDirectory;

        public EventSelectorServerTests()
        {
            IOTools.WorkingDirectory = data;
            Logger.Init(data.CreateSubdirectory("log"));
            data.CreateSubdirectory("httpfiles");
            DatabaseFactory.Init(new DB.DatabaseFactory(data, data.CreateSubdirectory("events")));
        }

        public void Dispose()
        {
            Logger.CleanUp();
            IOTools.WorkingDirectory = previous;
            data.Delete(true);
        }

        private static Event AddEvent(string name)
        {
            var ev = new Event { Name = name };
            using var db = DatabaseFactory.Open(Guid.Empty);
            Assert.True(db.Insert(ev));
            return ev;
        }

        private sealed class Opener : IEventOpener
        {
            public readonly TaskCompletionSource<Guid> Opened = new TaskCompletionSource<Guid>();
            public void OpenEvent(Guid eventId) { Opened.TrySetResult(eventId); }
            public void AddEvent(Event newEvent) { using var db = DatabaseFactory.Open(Guid.Empty); db.Insert(newEvent); }
        }

        private static int FreePort()
        {
            var socket = new TcpListener(IPAddress.Loopback, 0);
            socket.Start();
            int port = ((IPEndPoint)socket.LocalEndpoint).Port;
            socket.Stop();
            return port;
        }

        private sealed class Selector : EventSelectorEditor
        {
            public Selector(SimpleEvent[] events) : base(events) { }
            public void Select(SimpleEvent e) { DoSetSelected(e); }
        }

        [Fact]
        public void OpenPicksTheRequestedEventNotTheSelectedOne()
        {
            var settings = ApplicationProfileSettings.Instance;
            var theme = Theme.Current;
            var instance = typeof(ApplicationProfileSettings).GetProperty(nameof(ApplicationProfileSettings.Instance));
            var current = typeof(Theme).GetProperty(nameof(Theme.Current));
            try
            {
                var colour = new ToolColor(50, 50, 50);
                instance.SetValue(null, new ApplicationProfileSettings());
                current.SetValue(null, new Theme { Shadows = false, Panel = colour, PanelAlt = colour, Hover = colour });

                var last = AddEvent("Last week");
                var next = AddEvent("Race Day");

                using var selector = new Selector(new[] { new SimpleEvent(last), new SimpleEvent(next) });
                selector.Select(selector.Objects.Single(e => e.ID == last.ID));
                Assert.Equal(last.ID, selector.Selected.ID);

                var opened = new List<Guid>();
                selector.OnOK += e => opened.Add(e.Selected.ID);
                selector.Open(Guid.NewGuid());
                Assert.Empty(opened);
                selector.Open(next.ID);
                Assert.Equal(new[] { next.ID }, opened);
            }
            finally
            {
                current.SetValue(null, theme);
                instance.SetValue(null, settings);
            }
        }

        [Fact]
        public async Task ManyWatchersShareAnAnswerNoOlderThanTheirQuestion()
        {
            int answered = 0;
            SemaphoreSlim begun = new SemaphoreSlim(0), finish = new SemaphoreSlim(0);
            using var server = new EventWebServer(data.FullName, action => Task.Run(() =>
            {
                Interlocked.Increment(ref answered);
                begun.Release();
                finish.Wait();
                action();
            }), new Opener()) { Url = "http://localhost:" + FreePort() + "/", ThisMachineOnly = true };
            server.Start();
            string url = server.Url + "api/v1/app/events";
            using var http = new HttpClient(new SocketsHttpHandler { AutomaticDecompression = DecompressionMethods.All });

            for (int i = 0; ; i++)
            {
                try { await http.GetStringAsync(server.Url + "api/v1/openapi.json"); break; }
                catch (HttpRequestException) when (i < 50) { await Task.Delay(100); }
            }

            Task<string> first = http.GetStringAsync(url);
            Assert.True(await begun.WaitAsync(10000));
            // Too late for the first answer, which began before this event was there.
            Event added = AddEvent("Race Day");
            Task<string>[] watchers = Enumerable.Range(0, 20).Select(_ => http.GetStringAsync(url)).ToArray();
            await Task.Delay(1000);
            finish.Release(100);

            await first;
            Assert.All(await Task.WhenAll(watchers), text => Assert.Contains(added.ID.ToString(), text));
            Assert.Equal(2, answered);

            await http.GetStringAsync(url);
            Assert.Equal(3, answered);
        }

        [Fact]
        public async Task EventSelectorCanListAndOpenEvents()
        {
            var opener = new Opener();
            using var server = new EventWebServer(null, null, opener);
            server.Url = "http://localhost:" + FreePort() + "/";
            var ev = AddEvent("Race Day");
            Assert.True(server.Start());

            using var http = new HttpClient { BaseAddress = new Uri(server.Url), Timeout = TimeSpan.FromSeconds(10) };
            HttpResponseMessage info = null;
            for (int i = 0; info == null; i++)
            {
                try { info = await http.GetAsync("api/v1"); }
                catch (HttpRequestException) when (i < 50) { await Task.Delay(100); }
            }
            Assert.Null((string)JObject.Parse(await info.Content.ReadAsStringAsync())["eventId"]);

            foreach (string path in new[] { "event", "races", "stages", "race-control", "app", "settings" })
            {
                var refused = await http.GetAsync("api/v1/" + path);
                Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
                Assert.Contains("no_event", await refused.Content.ReadAsStringAsync());
            }
            Assert.Contains("No event is open", await http.GetStringAsync(""));
            Assert.Contains("null", await http.GetStringAsync("current"));
            Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("api/v1/openapi.json")).StatusCode);

            Assert.Contains("Race Day", await http.GetStringAsync("api/v1/app/events"));

            var open = await http.PostAsync("api/v1/app/events/" + ev.ID + "/open", new StringContent("{}"));
            Assert.Equal(HttpStatusCode.OK, open.StatusCode);
            Assert.Equal(ev.ID, await opener.Opened.Task.WaitAsync(TimeSpan.FromSeconds(10)));
        }

        // What another device gets when it says it asked for localhost. 127.0.0.2 stands in for it:
        // like any other device, its address isn't the one it connects to.
        private static async Task<string> AskFromElsewhere(string url)
        {
            var uri = new Uri(url);
            using var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
            socket.Bind(new IPEndPoint(IPAddress.Parse("127.0.0.2"), 0));
            await socket.ConnectAsync(IPAddress.Loopback, uri.Port);
            using var stream = new NetworkStream(socket);
            await stream.WriteAsync(System.Text.Encoding.ASCII.GetBytes("GET /api/v1 HTTP/1.1\r\nHost: localhost:" + uri.Port + "\r\nConnection: close\r\n\r\n"));
            using var reader = new StreamReader(stream);
            try
            {
                return await reader.ReadToEndAsync();
            }
            catch (IOException)
            {
                return "";
            }
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task ClaimingToBeLocalhostDoesNotGetAnotherDeviceIn(bool thisMachineOnly)
        {
            if (OperatingSystem.IsMacOS())
                return; // It has no 127.0.0.2.
            using var server = new EventWebServer(Path.Combine(data.FullName, "events"), null, new Opener()) { ThisMachineOnly = thisMachineOnly };
            server.Url = "http://localhost:" + FreePort() + "/";
            Assert.True(server.Start());
            for (int i = 0; !server.Listening && i < 50; i++)
                await Task.Delay(100);

            string answer = await AskFromElsewhere(server.Url);
            if (thisMachineOnly)
                Assert.Empty(answer);
            else
                Assert.Contains("FPVTrackside", answer);
        }

        private sealed class FakeSharing : Webb.Api.INetworkSharing
        {
            public bool? Asked;
            public bool Shared { get; set; }
            public bool Asking => false;
            public string Problem => null;
            public int Port => 8080;
            public void Share(bool on) { Asked = on; }
        }

        [Fact]
        public async Task OnlyThisMachineConnectsUntilShared()
        {
            using var server = new EventWebServer(Path.Combine(data.FullName, "events"), null, new Opener()) { ThisMachineOnly = true };
            var sharing = new FakeSharing();
            server.RestApi.Sharing = sharing;
            server.Url = "http://localhost:" + FreePort() + "/";
            Assert.True(server.Start());
            using var http = new HttpClient { BaseAddress = new Uri(server.Url), Timeout = TimeSpan.FromSeconds(10) };
            for (int i = 0; !server.Listening && i < 50; i++)
                await Task.Delay(100);

            Assert.False(server.OnNetwork);
            using (var info = await http.GetAsync("api/v1"))
                Assert.False(info.Headers.Contains("Access-Control-Allow-Origin"));
            Assert.Empty((JArray)JObject.Parse(await http.GetStringAsync("api/v1/network"))["addresses"]);

            using (var evil = new HttpRequestMessage(HttpMethod.Put, "api/v1/network") { Content = new StringContent("{\"shared\":true}") })
            {
                evil.Headers.Add("Origin", "http://evil.example");
                using var refused = await http.SendAsync(evil);
                Assert.Equal(HttpStatusCode.Unauthorized, refused.StatusCode);
                Assert.Null(sharing.Asked);
            }
            using (var ours = await http.PutAsync("api/v1/network", new StringContent("{\"shared\":true}")))
                Assert.Equal(HttpStatusCode.OK, ours.StatusCode);
            Assert.True(sharing.Asked);

            // Opening the port again leaves the server answering.
            server.Relisten();
            await Task.Delay(300);
            for (int i = 0; !server.Listening && i < 80; i++)
                await Task.Delay(100);
            using (var again = await http.GetAsync("api/v1"))
                Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        }

        [Fact]
        public void WindowsIsAskedOnlyForThisPortAndTheVideoServer()
        {
            string commands = NetworkSharing.WindowsCommands(@"C:\Windows\System32\netsh.exe", 8080, "S-1-5-21-1", @"C:\Race Night\mediamtx.exe");
            Assert.Contains("url=http://+:8080/ sddl=D:(A;;GX;;;S-1-5-21-1)", commands);
            Assert.All(commands.Split(" & "), c => Assert.StartsWith(@"C:\Windows\System32\netsh.exe ", c));
            Assert.Contains("program=\"C:\\Race Night\\mediamtx.exe\" remoteip=localsubnet", commands);
            Assert.All(commands.Split(" & ").Where(c => c.Contains("firewall add")), c => Assert.Contains("remoteip=localsubnet", c));
        }

        [Fact]
        public async Task OtherWebsitesCannotFrameThePagesThatChangeThings()
        {
            using var server = new EventWebServer(Path.Combine(data.FullName, "events"), null, new Opener());
            server.Url = "http://localhost:" + FreePort() + "/";
            Assert.True(server.Start());
            using var http = new HttpClient { BaseAddress = new Uri(server.Url), Timeout = TimeSpan.FromSeconds(10) };
            for (int i = 0; !server.Listening && i < 50; i++)
                await Task.Delay(100);

            foreach (string page in new[] { "arena/", "Arena/rounds", "seeder/", "api/v1/docs" })
            {
                using var response = await http.GetAsync(page);
                Assert.Equal("SAMEORIGIN", Assert.Single(response.Headers.GetValues("X-Frame-Options")));
            }
            using var results = await http.GetAsync("");
            Assert.False(results.Headers.Contains("X-Frame-Options"));
        }

        [Fact]
        public async Task OnlyServesWebFilesAndEventFiles()
        {
            const string secret = "not for the web";
            string Write(string contents, params string[] path)
            {
                string file = Path.Combine(path.Prepend(data.FullName).ToArray());
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                File.WriteAllText(file, contents);
                return file;
            }

            string ev = Guid.NewGuid().ToString();
            string users = Write(secret, "WebUsers.json");
            Write(secret, "data", "settings.json");
            Write(secret, "httpfiles-private", "a.json");
            Write(secret, "events-private", "a.json");
            Write(secret, "events", ev + "-private", "a.json");
            Write(secret, "events", "loose.json");
            Write("css", "httpfiles", "custom.css");
            Write("channels", "httpfiles", "Channels.json");
            Write("logo", "img", "custom.txt");
            Write("event", "events", ev, "Event.json");
            Write("race", "events", ev, "race 1", "Race.json");

            using var server = new EventWebServer(Path.Combine(data.FullName, "events"), null, new Opener());
            server.Url = "http://localhost:" + FreePort() + "/";
            Assert.True(server.Start());
            using var http = new HttpClient { BaseAddress = new Uri(server.Url), Timeout = TimeSpan.FromSeconds(10) };
            for (int i = 0; !server.Listening && i < 50; i++)
                await Task.Delay(100);

            Assert.Equal("css", await http.GetStringAsync("httpfiles/custom.css"));
            Assert.Equal("channels", await http.GetStringAsync("httpfiles/Channels.json"));
            Assert.Equal("logo", await http.GetStringAsync("img/custom.txt"));
            Assert.Equal("event", await http.GetStringAsync("events/" + ev + "/Event.json"));
            Assert.Equal("race", await http.GetStringAsync("events/" + ev + "/race%201/Race.json"));
            Assert.Contains("No event is open", await http.GetStringAsync("Lap%20Records"));

            string rooted = Uri.EscapeDataString(users);
            var leaked = new List<string>();
            foreach (string path in new[]
            {
                "WebUsers.json",
                "data/settings.json",
                rooted,
                "httpfiles/" + rooted,
                "httpfiles/..%5CWebUsers.json",
                "httpfiles/..%2FWebUsers.json",
                "httpfiles/..%5Chttpfiles-private%5Ca.json",
                "httpfiles%5C..%5CWebUsers.json",
                "img/..%5CWebUsers.json",
                "events/loose.json",
                "events/" + rooted,
                "events/..%5CWebUsers.json",
                "events/..%2FWebUsers.json",
                "events/..%5Cevents-private%5Ca.json",
                "events/" + ev + "/" + rooted,
                "events/" + ev + "/..%5C..%5CWebUsers.json",
                "events/" + ev + "/..%5C" + ev + "-private%5Ca.json",
            })
            {
                if ((await http.GetStringAsync(path)).Contains(secret))
                    leaked.Add(path);
            }
            Assert.True(leaked.Count == 0, "Served: " + string.Join("\n", leaked));
        }

        [Fact]
        public async Task StoppingNeverWaitsForTheUIThread()
        {
            // A UI thread that never gets round to the call, because it's the one stopping the server.
            var queued = new TaskCompletionSource<Action>();
            var server = new EventWebServer(null, a => queued.TrySetResult(a), new Opener());
            server.Url = "http://localhost:" + FreePort() + "/";
            server.Start();

            using var http = new HttpClient { BaseAddress = new Uri(server.Url) };
            _ = Task.Run(async () =>
            {
                while (!queued.Task.IsCompleted)
                {
                    try { await http.GetAsync("api/v1"); }
                    catch (HttpRequestException) { await Task.Delay(50); }
                }
            });
            await queued.Task.WaitAsync(TimeSpan.FromSeconds(10));

            await Task.Run(server.Dispose).WaitAsync(TimeSpan.FromSeconds(5));
        }

        [Fact]
        public async Task ADeviceThatStallsHoldsUpNobody()
        {
            File.WriteAllBytes(Path.Combine(data.FullName, "httpfiles", "big.bin"), new byte[40 * 1024 * 1024]);
            var server = new EventWebServer(null, null, new Opener());
            int port = FreePort();
            server.Url = "http://localhost:" + port + "/";
            server.Start();
            using var http = new HttpClient { BaseAddress = new Uri(server.Url), Timeout = TimeSpan.FromSeconds(3) };
            Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("api/v1")).StatusCode);

            var stalled = new List<TcpClient>();
            foreach (string request in new[] { "POST /api/v1/pilots HTTP/1.1\r\nHost: localhost:" + port + "\r\nContent-Length: 1000\r\n\r\n{", "GET /httpfiles/big.bin HTTP/1.1\r\nHost: localhost:" + port + "\r\n\r\n" })
            {
                var client = new TcpClient("localhost", port) { ReceiveBufferSize = 1024 };
                client.GetStream().Write(System.Text.Encoding.ASCII.GetBytes(request));
                stalled.Add(client);
            }
            await Task.Delay(300);
            Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("api/v1")).StatusCode);
            Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await http.PostAsync("api/v1/pilots", new ByteArrayContent(new byte[17 * 1024 * 1024]))).StatusCode);

            await Task.Run(server.Dispose).WaitAsync(TimeSpan.FromSeconds(5));
            stalled.ForEach(c => c.Dispose());
        }

        [Fact]
        public async Task ServerCanStopStraightAfterStarting()
        {
            int port = FreePort();
            for (int i = 0; i < 30; i++)
            {
                var server = new EventWebServer(null, null, new Opener());
                server.Url = "http://localhost:" + port + "/";
                server.Start();
                await Task.Delay(i % 5);
                await Task.Run(server.Dispose).WaitAsync(TimeSpan.FromSeconds(5));
            }
        }

        [Fact]
        public void WorksWithoutItsStyleSheet()
        {
            // A file where the folder should be, so style.css can't be created.
            string folder = Path.Combine(data.FullName, "httpfiles");
            Directory.Delete(folder);
            File.WriteAllText(folder, "");

            using var server = new EventWebServer(null, null, new Opener());
            Assert.NotNull(server.RestApi);
        }

        [Fact]
        public async Task PortInUseRetriesUntilItIsFree()
        {
            // Both IPv4 and IPv6, or the server falls back to whichever is free.
            var socket = TcpListener.Create(0);
            socket.Start();
            try
            {
                var server = new EventWebServer(null, null, new Opener());
                server.Url = "http://localhost:" + ((IPEndPoint)socket.LocalEndpoint).Port + "/";
                server.Start();
                await Task.Delay(300);
                Assert.True(server.Running);
                Assert.False(server.Listening);

                socket.Stop();
                for (int i = 0; i < 100 && !server.Listening; i++)
                    await Task.Delay(100);
                Assert.True(server.Listening);

                await Task.Run(server.Dispose).WaitAsync(TimeSpan.FromSeconds(4));
                Assert.False(server.Listening);
            }
            finally { socket.Stop(); }
        }
    }
}
