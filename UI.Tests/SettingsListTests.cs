using Newtonsoft.Json.Linq;
using RaceLib;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using Tools;
using Webb;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class SettingsListTests : IDisposable
    {
        private readonly DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");
        private readonly DirectoryInfo previous = IOTools.WorkingDirectory;

        public class Gate
        {
            public string Name { get; set; } = "Gate";
            public int Number { get; set; }
            public string Password { get; set; } = "";
            public string HostName { get; set; } = "";
            public string Filename { get; set; } = "";
        }

        // Only the settings lists and the video of the window are asked for.
        public class Window : DispatchProxy
        {
            public AppSettingsList[] Lists;
            public VideoViewers Viewers;
            protected override object Invoke(MethodInfo method, object[] args)
            {
                if (method.Name == nameof(IAppControl.WatchVideo))
                    return new AppLiveVideo { Port = 1, Channels = new List<AppChannelVideo>(), Cameras = new List<AppCamera>() };
                if (method.Name == "get_" + nameof(IAppControl.VideoViewers))
                    return Viewers;
                return method.Name == "get_" + nameof(IAppControl.SettingsLists) ? Lists : throw new NotSupportedException(method.Name);
            }
        }

        public SettingsListTests()
        {
            IOTools.WorkingDirectory = data;
            Logger.Init(data.CreateSubdirectory("log"));
            data.CreateSubdirectory("httpfiles");
            DatabaseFactory.Init(new DB.DatabaseFactory(data, data.CreateSubdirectory("events")));
        }

        public void Dispose()
        {
            Webb.Api.ApiUsers.Reload();
            Logger.CleanUp();
            IOTools.WorkingDirectory = previous;
            data.Delete(true);
        }

        [Fact]
        public async Task ListsKeepWhatWasNotSentAndRefuseStaleSaves()
        {
            List<object> saved = new List<object> { new Gate { Name = "Start", Number = 1, Password = "hunter2" }, new Gate { Name = "Split", Number = 2 } };
            var window = DispatchProxy.Create<IAppControl, Window>();
            AppSettingsList List(string name, bool canAdd) => new AppSettingsList
            {
                Name = name, CanAdd = canAdd, Types = new List<AppSettingsListType> { new AppSettingsListType { Type = typeof(Gate), Label = "A gate" } },
                Load = () => saved.Cast<Gate>().Select(g => (object)new Gate { Name = g.Name, Number = g.Number, Password = g.Password, HostName = g.HostName }).ToList(), Save = items => saved = items,
            };
            ((Window)(object)window).Lists = new[] { List("gates", true), List("fixed", false), List("found", true) };
            ((Window)(object)window).Lists[2].Available = () => new List<AppSettingsAvailable> { new AppSettingsAvailable { Label = "Found", Item = new Gate { Name = "Found", Number = 5 } } };
            ((Window)(object)window).Lists[2].Save = items => saved = items.Cast<Gate>().All(g => g.Number > 0) ? items : throw Webb.Api.ApiException.BadRequest("number");

            using var events = new EventManager(new Profile(data, "Test"));
            using var server = new EventWebServer(events, null, null, new ToolColor[0], Path.Combine(data.FullName, "events"), null, window);
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            server.Url = "http://localhost:" + ((IPEndPoint)listener.LocalEndpoint).Port + "/";
            listener.Stop();
            Assert.True(server.Start());
            for (int i = 0; !server.Listening && i < 50; i++)
                await Task.Delay(100);

            using var http = new HttpClient { BaseAddress = new Uri(server.Url + "api/v1/settings-lists/"), Timeout = TimeSpan.FromSeconds(10) };
            async Task<(HttpStatusCode, JObject)> Put(string list, string revision, string items)
            {
                using var response = await http.PutAsync(list, new StringContent("{\"revision\":\"" + revision + "\",\"items\":" + items + "}", Encoding.UTF8, "application/json"));
                return (response.StatusCode, JObject.Parse(await response.Content.ReadAsStringAsync()));
            }

            JObject before = JObject.Parse(await http.GetStringAsync("gates"));
            string revision = (string)before["revision"];
            Assert.Equal("********", (string)before["items"][0]["values"]["password"]);
            Assert.Equal("A gate", (string)before["items"][0]["title"]);

            // Swapped round, one value changed, one added. The password comes back masked and is kept.
            var (status, _) = await Put("gates", revision, "[{\"key\":1,\"values\":{}},{\"key\":0,\"values\":{\"number\":7,\"password\":\"********\"}},{\"type\":\"gate\",\"values\":{\"name\":\"New\"}}]");
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Equal(new[] { "Split 2 ", "Start 7 hunter2", "New 0 " }, saved.Cast<Gate>().Select(g => g.Name + " " + g.Number + " " + g.Password));

            Assert.Equal(HttpStatusCode.Conflict, (await Put("gates", revision, "[]")).Item1);
            revision = (string)JObject.Parse(await http.GetStringAsync("gates"))["revision"];
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("gates", revision, "[{\"key\":0,\"values\":{}},{\"key\":0,\"values\":{}}]")).Item1);
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("gates", revision, "[{\"key\":9,\"values\":{}}]")).Item1);
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("gates", revision, "[{\"type\":\"Other\",\"values\":{}}]")).Item1);
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("fixed", revision, "[{\"key\":0,\"values\":{}}]")).Item1);
            Assert.Equal(3, saved.Count);

            // "Start" is second and has a password, which mustn't follow it to a new address.
            string Move(string rest) => "[{\"key\":0,\"values\":{}},{\"key\":1,\"values\":{\"hostName\":\"elsewhere\"" + rest + "}},{\"key\":2,\"values\":{}}]";
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("gates", revision, Move(""))).Item1);
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("gates", revision, Move(",\"password\":\"********\""))).Item1);
            Assert.Equal(HttpStatusCode.OK, (await Put("gates", revision, Move(",\"password\":\"new\""))).Item1);
            Assert.Equal("new", ((Gate)saved[1]).Password);

            revision = (string)JObject.Parse(await http.GetStringAsync("gates"))["revision"];
            foreach (string file in new[] { @"\\\\elsewhere\\share\\a.wav", "//elsewhere/share/a.wav", "/\\\\elsewhere/share", @"\\??\\UNC\\elsewhere\\a.wav", " //elsewhere/a", @"\\\\?\\C:\\a.wav" })
                foreach (string field in new[] { "filename", "name" })
                    Assert.Equal(HttpStatusCode.BadRequest, (await Put("gates", revision, "[{\"key\":0,\"values\":{\"" + field + "\":\"" + file + "\"}}]")).Item1);

            // Pages that stay connected hear about changes and don't hold up anyone else.
            using (var first = new StreamReader(await http.GetStreamAsync("../changes")))
            using (var second = new StreamReader(await http.GetStreamAsync("../changes")))
            {
                foreach (StreamReader page in new[] { first, second })
                    Assert.Equal("data: changed", await page.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(5)));
                await http.GetStringAsync("gates");
                server.Changes.Signal();
                foreach (StreamReader page in new[] { first, second })
                {
                    await page.ReadLineAsync();
                    Assert.Equal("data: changed", await page.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(5)));
                }
            }

            // Training follows the same rules as racing: this server has no race control, and opening events is for admins.
            foreach (string path in new[] { "pause", "resume" })
                using (var refused = await http.PostAsync("../training/" + path, null))
                    Assert.Contains("race_control_disabled", await refused.Content.ReadAsStringAsync());
            using (var refused = await http.PutAsync("../training/channels/R1", new StringContent("{}", Encoding.UTF8, "application/json")))
                Assert.Contains("race_control_disabled", await refused.Content.ReadAsStringAsync());
            Assert.Equal(Webb.Api.ApiRole.Admin, server.RestApi.Router.Routes.Single(r => r.Template == "training/open").Role);

            // A refused save leaves what was offered as it was.
            string from = (string)JArray.Parse(await http.GetStringAsync("found/available"))[0]["from"];
            revision = (string)JObject.Parse(await http.GetStringAsync("found"))["revision"];
            Assert.Equal(HttpStatusCode.BadRequest, (await Put("found", revision, "[{\"from\":\"" + from + "\",\"values\":{\"number\":-1}}]")).Item1);
            Assert.Equal(HttpStatusCode.OK, (await Put("found", revision, "[{\"from\":\"" + from + "\",\"values\":{}}]")).Item1);
            Assert.Equal(5, ((Gate)saved.Single()).Number);

            // Anyone may watch the pilots, but only an admin sees cameras no pilot is on.
            Webb.Api.ApiUsers.Reload();
            async Task<HttpStatusCode> Status(string path) { using var response = await http.GetAsync("../" + path); return response.StatusCode; }
            Assert.Equal(HttpStatusCode.OK, await Status("video?cameras=all"));
            Webb.Api.ApiUsers.Create("Boss", Webb.Api.ApiRole.Admin, "long enough");
            Webb.Api.ApiUsers.SetTrustThisMachine(false);
            Assert.Equal(HttpStatusCode.Unauthorized, await Status("video?cameras=all"));
            Assert.Equal(HttpStatusCode.OK, await Status("video"));

            // This computer always may, even when nobody at it has signed in. A browser on another site never does.
            foreach (VideoViewers viewers in Enum.GetValues<VideoViewers>())
            {
                ((Window)(object)window).Viewers = viewers;
                Assert.Equal(1, (int)JObject.Parse(await http.GetStringAsync("../video"))["port"]);
            }
            using (var other = new HttpRequestMessage(HttpMethod.Get, "../video") { Headers = { { "Sec-Fetch-Site", "cross-site" } } })
                Assert.Equal(HttpStatusCode.Forbidden, (await http.SendAsync(other)).StatusCode);

            using var still = new StreamReader(await http.GetStreamAsync("../changes"));
            await still.ReadLineAsync();
            Assert.True(await Task.Run(server.Stop).WaitAsync(TimeSpan.FromSeconds(10)));
        }
    }
}
