using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace Webb.Api
{
    // Lets other devices at the venue open FPVTrackside. Supplied by the app, which has to ask the
    // operating system for permission.
    public interface INetworkSharing
    {
        // Other devices may connect, and the web server is really listening for them.
        bool Shared { get; }

        // Waiting for someone to answer the operating system's permission question.
        bool Asking { get; }

        // Why the last attempt failed, or null.
        string Problem { get; }

        int Port { get; }

        // Returns at once. Watch the properties for the outcome.
        void Share(bool on);
    }

    // /api/v1/network
    public partial class RestApi
    {
        public INetworkSharing Sharing { get; set; }

        private void RegisterNetwork()
        {
            const string tag = "Network";
            Add(new ApiRoute
            {
                Method = "GET", Template = "network", Tag = tag, Summary = "Whether other devices can connect", ResponseType = typeof(NetworkDto), OffUIThread = true,
                Handler = r => Network(),
            });
            Add(new ApiRoute
            {
                Method = "PUT", Template = "network", Tag = tag, Summary = "Let other devices connect, or stop them", RequestType = typeof(NetworkRequest), ResponseType = typeof(NetworkDto),
                Description = "Only from the FPVTrackside machine. The first time, Windows asks for permission on its screen: `asking` is true until someone answers. Also lets people who are signed in run races from other devices.",
                Writes = true, Role = ApiRole.Admin, OffUIThread = true,
                Handler = r =>
                {
                    if (!ApiAuth.IsTrustedLocal(r.Context))
                        throw new ApiException(403, "forbidden", "this can only be changed on the FPVTrackside machine");
                    NetworkRequest body = r.BodyAs<NetworkRequest>();
                    if (body.Shared == null)
                        throw ApiException.BadRequest("'shared' is required");
                    RequireSharing().Share(body.Shared.Value);
                    return Network();
                },
            });
        }

        private INetworkSharing RequireSharing()
        {
            if (Sharing == null)
                throw new ApiException(501, "not_available", "this FPVTrackside can't change its network access (e.g. the API sandbox)");
            return Sharing;
        }

        private object Network()
        {
            INetworkSharing sharing = RequireSharing();
            return new NetworkDto
            {
                Shared = sharing.Shared,
                Asking = sharing.Asking,
                Problem = sharing.Problem,
                Addresses = sharing.Shared ? LanAddresses().Select(ip => "http://" + ip + ":" + sharing.Port + "/" + Arena.ArenaUi.Prefix + "/").ToList() : new List<string>(),
            };
        }

        // Networks with a router first: a venue laptop also has virtual adapters nobody can reach.
        private static IEnumerable<string> LanAddresses()
        {
            return NetworkInterface.GetAllNetworkInterfaces()
                .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback && n.NetworkInterfaceType != NetworkInterfaceType.Tunnel)
                .Select(n => n.GetIPProperties())
                .OrderByDescending(p => p.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork))
                .SelectMany(p => p.UnicastAddresses)
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !a.Address.ToString().StartsWith("169.254."))
                .Select(a => a.Address.ToString()).Distinct();
        }
    }

    [Doc("Whether other devices at the venue can open FPVTrackside.")]
    public class NetworkDto
    {
        [Doc("Other devices can connect.")] public bool Shared { get; set; }
        [Doc("Waiting for someone to answer the permission question on the FPVTrackside machine.")] public bool Asking { get; set; }
        [Doc("Why the last attempt failed, or null.")] public string Problem { get; set; }
        [Doc("Addresses to open on other devices, most likely first. Empty while not shared.")] public List<string> Addresses { get; set; }
    }

    [Doc("Let other devices connect, or stop them.")]
    public class NetworkRequest
    {
        [Doc("Let them connect.", Required = true)] public bool? Shared { get; set; }
    }
}
