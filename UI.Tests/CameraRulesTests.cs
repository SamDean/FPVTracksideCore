using ImageServer;
using Webb.Api;
using Xunit;

namespace UI.Tests
{
    public class CameraRulesTests
    {
        private static VideoConfig Camera(string url, string format)
        {
            return new VideoConfig { URL = url, VideoMode = new Mode { Format = format } };
        }

        [Theory]
        [InlineData(null, "")]
        [InlineData("", "yuyv422")]
        [InlineData(null, "H264_ES")]
        [InlineData(null, "Unknown subtype - 30323449-0000-0010-8000-00aa00389b71")]
        [InlineData("rtmp://0.0.0.0:19301", "rtmp")]
        [InlineData("rtmp://10.0.0.5/live/a?key=b&c=d", "rtmp")]
        public void RealCamerasAreAllowed(string url, string format)
        {
            EventLayerAppControl.CheckCommandText(Camera(url, format), new VideoConfig[0]);
        }

        [Theory]
        [InlineData("file://server/share/a.mp4", "")]
        [InlineData("http://10.0.0.5/a", "")]
        [InlineData("a.mp4", "")]
        [InlineData("rtmp://h\" -y x/a", "")]
        [InlineData(null, "mjpeg -y C:/a.txt")]
        [InlineData(null, "mjpeg\"")]
        [InlineData(null, "mjpeg\n")]
        public void TextThatCouldAddOptionsIsRefused(string url, string format)
        {
            Assert.Throws<ApiException>(() => EventLayerAppControl.CheckCommandText(Camera(url, format), new VideoConfig[0]));
            EventLayerAppControl.CheckCommandText(Camera(url, format), new[] { Camera(url, format) });
        }

        [Theory]
        [InlineData("rtmp://10.0.0.5/live/a\" -y \"C:/x.txt")]
        [InlineData("rtmp://10.0.0.5/live/a\\")]
        public void QuotesInAStreamAddressAreEscaped(string url)
        {
            VideoConfig camera = Camera(url, "rtmp");
            EventLayerAppControl.CheckCommandText(camera, new VideoConfig[0]);
            Assert.DoesNotContain(camera.URL, c => c == '"' || c == '\\' || c == ' ');
        }
    }
}
