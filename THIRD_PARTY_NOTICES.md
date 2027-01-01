# Third-party software

FPVTrackside is MIT licensed (see [LICENSE.md](LICENSE.md)). It is built with and ships the software below. Every part is open source, except the GMFBridge filter, which is free to use and redistribute.

## Desktop app

| Software | Licence | Used for |
|---|---|---|
| [.NET](https://github.com/dotnet/runtime) | MIT | The runtime. SDK packages from Microsoft carry its .NET Library licence; their source is MIT |
| [MonoGame](https://github.com/MonoGame/MonoGame), with SharpDX, SDL, OpenAL Soft and NVorbis | Ms-PL; MIT; zlib; LGPL; MIT | The window, drawing and sound |
| [SkiaSharp](https://github.com/mono/SkiaSharp) | MIT (Skia: BSD-3-Clause) | Text and pictures |
| [FFmpeg](https://ffmpeg.org) | LGPL 2.1 or later; the Windows build LGPL 3 or later | Capture, recording and replay |
| [FFmpeg.AutoGen](https://github.com/Ruslan-B/FFmpeg.AutoGen) | LGPL 3 | Calling FFmpeg |
| [OpenH264](https://github.com/cisco/openh264), inside FFmpeg | BSD-2-Clause | Live video without a graphics card encoder |
| [MediaMTX](https://github.com/bluenviron/mediamtx) | MIT | Live video to browsers |
| [OpenCV](https://opencv.org) and [OpenCvSharp](https://github.com/shimat/opencvsharp) | Apache 2.0 | ArUco timing by camera |
| The libraries in `Timing/native/osx-arm64` | Each library's own open-source licence; x264 and x265 are GPL 2 or later | OpenCV and its video support on Macs |
| [DirectShow.NET](https://directshownet.sourceforge.net), [Media Foundation .NET](https://mfnet.sourceforge.net) and Windows Media Lib | LGPL 2.1 or BSD | Windows capture devices |
| [GMFBridge](http://www.gdcl.co.uk/gmfbridge/) | Free to use and redistribute, by GDCL | Recording with DirectShow |
| [ClosedXML](https://github.com/ClosedXML/ClosedXML), with Open XML SDK, ExcelNumberFormat, RBush and SixLabors.Fonts 1.0 | MIT; Apache 2.0 | Spreadsheets |
| [Newtonsoft.Json](https://github.com/JamesNK/Newtonsoft.Json) | MIT | JSON |
| [MoonSharp](https://github.com/moonsharp-devs/moonsharp) | BSD-3-Clause | Lua round formats |
| [SocketIOClient](https://github.com/doghappy/socket.io-client-csharp) | MIT | RotorHazard |
| [obs-websocket-dotnet](https://github.com/BarRaider/obs-websocket-dotnet), with Websocket.Client and Rx.NET | MIT; MIT; Apache 2.0 | OBS |
| [ZXing.Net](https://github.com/micjahn/ZXing.Net) | Apache 2.0 | QR codes |
| [Playwright](https://github.com/microsoft/playwright-dotnet) | MIT | Showing web pages |
| [Norwester](https://jamiewilson.io/norwester/) | SIL Open Font Licence 1.1 | A font for themes |

## Web pages

| Software | Licence |
|---|---|
| [Nuxt](https://nuxt.com), [Vue](https://vuejs.org), [Nuxt UI](https://ui.nuxt.com), [Tailwind CSS](https://tailwindcss.com) | MIT |
| [three.js](https://threejs.org) | MIT |
| [Lucide](https://lucide.dev) icons | ISC |
| [Barlow Condensed](https://github.com/jpt/barlow) | SIL Open Font Licence 1.1 |

Their dependencies are listed, each with its licence, in `ArenaUI/package-lock.json` and `SeederUI/package-lock.json`. All are open source.
