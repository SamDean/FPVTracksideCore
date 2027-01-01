using ExternalData;
using Newtonsoft.Json.Linq;
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Tools;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class ObsTests : IDisposable
    {
        private readonly DirectoryInfo data = Directory.CreateTempSubdirectory("ft-test-");

        public ObsTests() { Logger.Init(data.CreateSubdirectory("log")); }

        public void Dispose()
        {
            Logger.CleanUp();
            data.Delete(true);
        }

        // Just enough of OBS's websocket protocol to let a client in and note what it asks for.
        private sealed class FakeObs : IDisposable
        {
            private readonly HttpListener listener = new HttpListener();
            public readonly BlockingCollection<string> Requests = new BlockingCollection<string>();

            public FakeObs(int port)
            {
                listener.Prefixes.Add("http://127.0.0.1:" + port + "/");
                listener.Start();
                _ = Task.Run(Serve);
            }

            private async Task Serve()
            {
                try
                {
                    HttpListenerContext context = await listener.GetContextAsync();
                    string protocol = context.Request.Headers["Sec-WebSocket-Protocol"];
                    WebSocket socket = (await context.AcceptWebSocketAsync(protocol)).WebSocket;
                    await Send(socket, 0, new JObject { ["obsWebSocketVersion"] = "5.0.0", ["rpcVersion"] = 1 });
                    byte[] buffer = new byte[65536];
                    while (socket.State == WebSocketState.Open)
                    {
                        WebSocketReceiveResult got = await socket.ReceiveAsync(new ArraySegment<byte>(buffer), CancellationToken.None);
                        if (got.MessageType == WebSocketMessageType.Close)
                            return;
                        JObject message = JObject.Parse(Encoding.UTF8.GetString(buffer, 0, got.Count));
                        if ((int)message["op"] == 1)
                            await Send(socket, 2, new JObject { ["negotiatedRpcVersion"] = 1 });
                        if ((int)message["op"] == 6)
                        {
                            JToken request = message["d"];
                            await Send(socket, 7, new JObject { ["requestType"] = request["requestType"], ["requestId"] = request["requestId"], ["requestStatus"] = new JObject { ["result"] = true, ["code"] = 100 }, ["responseData"] = new JObject() });
                            Requests.Add((string)request["requestType"]);
                        }
                    }
                }
                catch (Exception e) when (e is HttpListenerException || e is ObjectDisposedException || e is WebSocketException)
                {
                    Requests.CompleteAdding();
                }
            }

            private static Task Send(WebSocket socket, int op, JObject data)
            {
                return socket.SendAsync(Encoding.UTF8.GetBytes(new JObject { ["op"] = op, ["d"] = data }.ToString()), WebSocketMessageType.Text, true, CancellationToken.None);
            }

            public void Dispose()
            {
                listener.Close();
            }
        }

        private static int FreePort()
        {
            TcpListener probe = new TcpListener(IPAddress.Loopback, 0);
            probe.Start();
            int port = ((IPEndPoint)probe.LocalEndpoint).Port;
            probe.Stop();
            return port;
        }

        [Fact]
        public void FiltersAndHotkeysWorkWhenObsStartsAfterFPVTrackside()
        {
            int port = FreePort();
            using (OBSRemoteControl obs = new OBSRemoteControl("127.0.0.1", port, ""))
            {
                obs.Connect();
                obs.ConnectWait();
                Assert.False(obs.Connected);

                using (FakeObs fake = new FakeObs(port))
                {
                    string request;
                    obs.SetSourceFilterEnabled("Camera", "Blur", true);
                    Assert.True(fake.Requests.TryTake(out request, 15000), "the filter was never changed");
                    Assert.Equal("SetSourceFilterEnabled", request);

                    obs.TriggerHotKeyAction("Replay");
                    Assert.True(fake.Requests.TryTake(out request, 15000), "the hotkey was never pressed");
                    Assert.Equal("TriggerHotkeyByName", request);
                }
            }
        }

        [Fact]
        public void CapturesSayWhichGate()
        {
            Assert.Equal(3, new CaptureDetails(3, Microsoft.Xna.Framework.Color.Red, null).TimingSystemIndex);
        }
    }
}
