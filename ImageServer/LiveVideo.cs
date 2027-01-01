using System;
using System.Collections.Generic;

namespace ImageServer
{
    /// <summary>Sends cameras to browsers. Supplied by the platform, like the capture frameworks.</summary>
    public interface ILiveVideo : IDisposable
    {
        /// <summary>The port browsers connect to, or 0 while it isn't running.</summary>
        int WebRtcPort { get; }

        /// <summary>Whether other devices may connect. Changing it restarts the video server.</summary>
        bool OnNetwork { get; set; }

        /// <summary>Streams these cameras for a while. Call again to keep them going. Cameras no longer listed stop.</summary>
        void Want(IEnumerable<FrameSource> sources);

        /// <summary>The camera's path on the video server, or null when it isn't streaming.</summary>
        string PathOf(FrameSource source);

        /// <summary>Whether browsers are using this camera, so it mustn't be paused.</summary>
        bool IsWatched(FrameSource source);
    }
}
