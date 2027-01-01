using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using FFmpeg.AutoGen;

namespace FfmpegMediaPlatform
{
    /// <summary>
    /// Encodes frames to H.264 with as little delay as possible and publishes them to an RTSP
    /// server. Not thread safe: use one from a single thread.
    /// </summary>
    public sealed unsafe class LiveVideoEncoder : IDisposable
    {
        // Enough for FPV detail without flooding venue Wi-Fi: about 4 Mbit/s at 720p60.
        private const double BitsPerPixel = 0.075;

        private AVFormatContext* format;
        private AVCodecContext* codec;
        private AVFrame* frame;
        private AVPacket* packet;
        private SwsContext* scaler;
        private AVStream* stream;
        private long lastPts = -1;
        private bool headerWritten;

        public string EncoderName { get; private set; }
        public int Width { get; private set; }
        public int Height { get; private set; }

        static LiveVideoEncoder()
        {
            FfmpegNativeLoader.EnsureRegistered();
        }

        private LiveVideoEncoder() { }

        /// <summary>Hardware encoders this platform may have, then the CPU. Being in FFmpeg doesn't mean the PC has the hardware.</summary>
        public static IEnumerable<string> Candidates()
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                return new[] { "h264_nvenc", "h264_qsv", "h264_amf", "libopenh264", "h264_mf" };
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
                return new[] { "h264_videotoolbox", "libopenh264" };
            // The FFmpeg of most distributions has x264 rather than OpenH264.
            return new[] { "h264_nvenc", "h264_qsv", "libopenh264", "libx264" };
        }

        /// <summary>
        /// Opens the first encoder that really works here. Throws when none does, or the server can't be reached.
        /// </summary>
        public static LiveVideoEncoder Open(string rtspUrl, int width, int height, double frameRate, IEnumerable<string> encoders = null)
        {
            List<string> failures = new List<string>();
            foreach (string name in encoders ?? Candidates())
            {
                LiveVideoEncoder encoder = new LiveVideoEncoder();
                try
                {
                    if (encoder.TryOpenCodec(name, width, height, frameRate, out string failure))
                    {
                        encoder.Connect(rtspUrl);
                        return encoder;
                    }
                    failures.Add(name + ": " + failure);
                }
                catch
                {
                    encoder.Dispose();
                    throw;
                }
                encoder.Dispose();
            }
            throw new InvalidOperationException("No H.264 encoder works on this PC. " + string.Join("; ", failures));
        }

        private bool TryOpenCodec(string name, int width, int height, double frameRate, out string failure)
        {
            failure = null;
            AVCodec* found = ffmpeg.avcodec_find_encoder_by_name(name);
            if (found == null)
            {
                failure = "not in this FFmpeg";
                return false;
            }

            EncoderName = name;
            Width = width & ~1;
            Height = height & ~1;
            AVPixelFormat pixels = name == "libopenh264" ? AVPixelFormat.AV_PIX_FMT_YUV420P : AVPixelFormat.AV_PIX_FMT_NV12;

            codec = ffmpeg.avcodec_alloc_context3(found);
            codec->width = Width;
            codec->height = Height;
            codec->pix_fmt = pixels;
            codec->time_base = new AVRational { num = 1, den = 90000 };
            codec->framerate = new AVRational { num = (int)Math.Round(frameRate * 1000), den = 1000 };
            codec->bit_rate = (long)(Width * Height * frameRate * BitsPerPixel);
            codec->rc_max_rate = codec->bit_rate;
            codec->rc_buffer_size = (int)(codec->bit_rate / frameRate * 4);
            // A new viewer waits for the next key frame.
            codec->gop_size = (int)Math.Round(frameRate);
            codec->max_b_frames = 0;
            codec->flags |= ffmpeg.AV_CODEC_FLAG_LOW_DELAY;
            // OpenH264 only makes this profile, and complains when asked for it.
            if (name != "libopenh264")
                codec->profile = ffmpeg.AV_PROFILE_H264_CONSTRAINED_BASELINE;

            AVDictionary* options = null;
            foreach (KeyValuePair<string, string> option in LowDelayOptions(name))
                ffmpeg.av_dict_set(&options, option.Key, option.Value, 0);

            int opened = ffmpeg.avcodec_open2(codec, found, &options);
            ffmpeg.av_dict_free(&options);
            if (opened < 0)
            {
                failure = ErrorText(opened);
                return false;
            }

            frame = ffmpeg.av_frame_alloc();
            frame->format = (int)pixels;
            frame->width = Width;
            frame->height = Height;
            Check(ffmpeg.av_frame_get_buffer(frame, 32), "frame buffer");
            packet = ffmpeg.av_packet_alloc();
            return true;
        }

        private static Dictionary<string, string> LowDelayOptions(string name)
        {
            switch (name)
            {
                case "h264_nvenc":
                    return new Dictionary<string, string> { { "preset", "p1" }, { "tune", "ull" }, { "zerolatency", "1" }, { "delay", "0" }, { "rc", "cbr" }, { "profile", "baseline" }, { "forced-idr", "1" } };
                case "h264_qsv":
                    return new Dictionary<string, string> { { "preset", "veryfast" }, { "async_depth", "1" }, { "low_delay_brc", "1" }, { "forced_idr", "1" } };
                case "h264_amf":
                    return new Dictionary<string, string> { { "usage", "ultralowlatency" }, { "quality", "speed" }, { "rc", "cbr" }, { "forced_idr", "1" } };
                case "libx264":
                    return new Dictionary<string, string> { { "preset", "ultrafast" }, { "tune", "zerolatency" }, { "profile", "baseline" } };
                case "h264_videotoolbox":
                    return new Dictionary<string, string> { { "realtime", "1" }, { "prio_speed", "1" }, { "allow_sw", "1" } };
                case "h264_mf":
                    return new Dictionary<string, string> { { "scenario", "display_remoting" } };
                default:
                    return new Dictionary<string, string> { { "allow_skip_frames", "0" }, { "rc_mode", "bitrate" } };
            }
        }

        private void Connect(string rtspUrl)
        {
            AVFormatContext* context = null;
            Check(ffmpeg.avformat_alloc_output_context2(&context, null, "rtsp", rtspUrl), "RTSP output");
            format = context;
            stream = ffmpeg.avformat_new_stream(format, null);
            Check(ffmpeg.avcodec_parameters_from_context(stream->codecpar, codec), "stream parameters");
            stream->time_base = codec->time_base;
            format->max_delay = 0;
            format->flags |= ffmpeg.AVFMT_FLAG_FLUSH_PACKETS;

            AVDictionary* options = null;
            ffmpeg.av_dict_set(&options, "rtsp_transport", "tcp", 0);
            // Small enough to go out over WebRTC without being cut up again.
            ffmpeg.av_dict_set(&options, "pkt_size", "1200", 0);
            int result = ffmpeg.avformat_write_header(format, &options);
            ffmpeg.av_dict_free(&options);
            Check(result, "connecting to the video server");
            headerWritten = true;
        }

        /// <summary>
        /// Encodes and sends one frame of 4 bytes a pixel. <paramref name="bottomUp"/> is true when the first row in memory is the bottom of the picture.
        /// </summary>
        public void Encode(IntPtr pixels, int sourceWidth, int sourceHeight, bool rgba, bool bottomUp, TimeSpan time)
        {
            scaler = ffmpeg.sws_getCachedContext(scaler,
                sourceWidth, sourceHeight, rgba ? AVPixelFormat.AV_PIX_FMT_RGBA : AVPixelFormat.AV_PIX_FMT_BGRA,
                Width, Height, codec->pix_fmt, ffmpeg.SWS_FAST_BILINEAR, null, null, null);
            if (scaler == null)
                throw new InvalidOperationException("Can't convert " + sourceWidth + "x" + sourceHeight + " frames");

            Check(ffmpeg.av_frame_make_writable(frame), "frame");

            int stride = sourceWidth * 4;
            byte* first = (byte*)pixels;
            byte*[] source = { bottomUp ? first + (long)stride * (sourceHeight - 1) : first, null, null, null };
            int[] sourceStride = { bottomUp ? -stride : stride, 0, 0, 0 };
            ffmpeg.sws_scale(scaler, source, sourceStride, 0, sourceHeight, frame->data, frame->linesize);

            // Two frames can share a clock tick, and the muxer refuses time that doesn't move on.
            long pts = Math.Max(lastPts + 1, (long)(time.TotalSeconds * 90000));
            lastPts = pts;
            frame->pts = pts;

            Check(ffmpeg.avcodec_send_frame(codec, frame), "encoding");
            while (true)
            {
                int received = ffmpeg.avcodec_receive_packet(codec, packet);
                if (received == ffmpeg.AVERROR(ffmpeg.EAGAIN) || received == ffmpeg.AVERROR_EOF)
                    return;
                Check(received, "encoding");

                packet->stream_index = stream->index;
                ffmpeg.av_packet_rescale_ts(packet, codec->time_base, stream->time_base);
                Check(ffmpeg.av_write_frame(format, packet), "sending video");
                ffmpeg.av_packet_unref(packet);
            }
        }

        private static void Check(int result, string what)
        {
            if (result < 0)
                throw new InvalidOperationException("Live video failed at " + what + ": " + ErrorText(result));
        }

        private static string ErrorText(int error)
        {
            const int size = 256;
            byte* buffer = stackalloc byte[size];
            ffmpeg.av_strerror(error, buffer, size);
            return Marshal.PtrToStringAnsi((IntPtr)buffer);
        }

        public void Dispose()
        {
            if (format != null)
            {
                if (headerWritten)
                    ffmpeg.av_write_trailer(format);
                ffmpeg.avformat_free_context(format);
                format = null;
            }
            if (scaler != null)
            {
                ffmpeg.sws_freeContext(scaler);
                scaler = null;
            }
            AVFrame* oldFrame = frame;
            ffmpeg.av_frame_free(&oldFrame);
            frame = null;
            AVPacket* oldPacket = packet;
            ffmpeg.av_packet_free(&oldPacket);
            packet = null;
            AVCodecContext* oldCodec = codec;
            ffmpeg.avcodec_free_context(&oldCodec);
            codec = null;
        }
    }
}
