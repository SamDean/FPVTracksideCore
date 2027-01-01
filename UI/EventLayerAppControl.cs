using Composition;
using Composition.Input;
using Composition.Nodes;
using ExternalData;
using ImageServer;
using RaceLib;
using RaceLib.Game;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Timing;
using Timing.Chorus;
using Timing.ELRS;
using Timing.ImmersionRC;
using Timing.RotorHazard;
using Timing.Velocidrone;
using Tools;
using UI.Nodes;
using UI.Video;
using Webb;
using Webb.Api;

namespace UI
{
    // The window side of the REST API (Webb.IAppControl). Each member does what
    // the matching button, menu item or keyboard shortcut does; names, checks
    // and errors are handled in Webb/Api/AppApi.cs. Called on the UI thread.
    public class EventLayerAppControl : IAppControl
    {
        private readonly EventLayer layer;

        public EventLayerAppControl(EventLayer layer)
        {
            this.layer = layer;
        }

        // ───────────────────────── tabs and scenes ─────────────────────────

        public IEnumerable<AppTabInfo> Tabs
        {
            get
            {
                return layer.TabbedMultiNode.AllTabs.Select(kvp => new AppTabInfo { Name = kvp.Key.Text, Enabled = kvp.Key.Enabled, Visible = kvp.Key.Visible });
            }
        }

        public string CurrentTab
        {
            get
            {
                TracksideTabbedMultiNode tabs = layer.TabbedMultiNode;
                return tabs.AllTabs.Where(kvp => kvp.Value == tabs.Showing).Select(kvp => kvp.Key.Text).FirstOrDefault();
            }
        }

        public void ShowTab(string tab)
        {
            // The tab's own click handler, so it refreshes what it shows just as a click would.
            TextButtonNode button = layer.TabbedMultiNode.AllTabs.First(kvp => kvp.Key.Text == tab).Key;
            button.ButtonNode.Click(null);
        }

        public VideoViewers VideoViewers { get { return ApplicationProfileSettings.Instance.LiveVideoViewers; } }

        public AppLiveVideo WatchVideo(bool allCameras)
        {
            AppLiveVideo video = new AppLiveVideo { Channels = new List<AppChannelVideo>() };
            ILiveVideo live = VideoFrameWorks.LiveVideo;
            if (live == null || layer.videoManager == null)
                return video;

            ChannelVideoInfo[] infos = layer.videoManager.CreateChannelVideoInfos()
                .Where(i => i.VideoBounds.SourceType == SourceTypes.FPVFeed && i.Channel != Channel.None).ToArray();
            FrameSource[] cameras = allCameras ? layer.videoManager.FrameSources.ToArray() : new FrameSource[0];
            live.Want(infos.Select(i => i.FrameSource).Concat(cameras).Distinct());
            video.Port = live.WebRtcPort;
            if (allCameras)
            {
                List<VideoConfig> configs = layer.videoManager.VideoConfigs;
                video.Cameras = configs.Select((config, key) =>
                {
                    FrameSource source = cameras.FirstOrDefault(c => c.VideoConfig == config);
                    return new AppCamera
                    {
                        Key = key,
                        Name = config.ToStringUnique(configs),
                        Path = source == null ? null : live.PathOf(source),
                        Connected = source?.HasPicture == true,
                        Recording = source?.Recording == true,
                        Width = source?.FrameWidth ?? 0,
                        Height = source?.FrameHeight ?? 0,
                        FrameRate = source?.MeasuredFps ?? 0,
                        Mirrored = source != null && config.Mirrored && !source.AppliesUserFlipMirror,
                    };
                }).ToList();
            }
            foreach (ChannelVideoInfo info in infos)
            {
                // The browser gets the picture the right way up but not mirrored, so the crop, which
                // is measured on the mirrored picture, has to be measured from the other side.
                bool mirrored = info.FrameSource.VideoConfig.Mirrored && !info.FrameSource.AppliesUserFlipMirror;
                RectangleF crop = info.ScaledRelativeSourceBounds;
                video.Channels.Add(new AppChannelVideo
                {
                    ChannelId = info.Channel.ID,
                    Path = live.PathOf(info.FrameSource),
                    X = mirrored ? 1 - crop.X - crop.Width : crop.X,
                    Y = crop.Y,
                    Width = crop.Width,
                    Height = crop.Height,
                    Mirrored = mirrored,
                });
            }
            return video;
        }

        public IEnumerable<string> Scenes { get { return Enum.GetNames(typeof(SceneManagerNode.Scenes)); } }

        public string CurrentScene { get { return layer.sceneManagerNode.Scene.ToString(); } }

        public void ShowLive()
        {
            layer.TabbedMultiNode.ShowLive();
        }

        public void ShowScene(string scene)
        {
            layer.TabbedMultiNode.ShowLive((SceneManagerNode.Scenes)Enum.Parse(typeof(SceneManagerNode.Scenes), scene));
        }

        public void ShowCommentators()
        {
            layer.TabbedMultiNode.ShowCommentators();
        }

        // ───────────────────────── view ─────────────────────────

        public AppView View
        {
            get
            {
                AutoRunner autoRunner = layer.AutoRunner;
                return new AppView
                {
                    PilotListVisible = layer.PilotListVisible,
                    WormVisible = layer.sceneManagerNode.WormVisible,
                    LapsVisible = layer.ChannelsGridNode.LapsVisible,
                    SubtitlesEnabled = layer.systemStatusNode?.Subtitles?.Value ?? false,
                    AutoRunnerPaused = autoRunner?.Paused ?? true,
                    AutoRunnerState = autoRunner?.State.ToString(),
                    AutoRunnerTimerSeconds = autoRunner != null && !autoRunner.Paused ? Math.Round(autoRunner.Timer.TotalSeconds, 1) : (double?)null,
                };
            }
        }

        public Units Units { get { return ApplicationProfileSettings.Instance.Units; } }
        public int ExportDecimalPlaces { get { return ApplicationProfileSettings.Instance.ExportDecimalPlaces; } }

        public void SetView(AppViewChange change)
        {
            SystemStatusNode status = layer.systemStatusNode;
            AutoRunner autoRunner = layer.AutoRunner;
            ChannelsGridNode channels = layer.ChannelsGridNode;

            if (change.PilotListVisible.HasValue)
                layer.ShowPilotList(change.PilotListVisible.Value);
            if (change.WormVisible.HasValue)
                layer.sceneManagerNode.SetWorm(change.WormVisible.Value);
            if (change.LapsVisible.HasValue)
                channels.SetLapsVisiblity(change.LapsVisible.Value);
            if (change.SubtitlesEnabled.HasValue)
                status?.Subtitles?.SetMute(!change.SubtitlesEnabled.Value);
            if (change.MuteTts.HasValue)
                status?.MuteTTS?.SetMute(change.MuteTts.Value);
            if (change.MuteWav.HasValue)
                status?.MuteWAV?.SetMute(change.MuteWav.Value);
            if (change.AutoRunnerPaused.HasValue && autoRunner != null && autoRunner.Paused != change.AutoRunnerPaused.Value)
                autoRunner.TogglePause();
            if (change.AutoRunnerAddSeconds.HasValue && autoRunner != null)
                autoRunner.Timer += TimeSpan.FromSeconds(change.AutoRunnerAddSeconds.Value);
            if (change.ChannelVisibility.HasValue)
            {
                for (int i = 0; i < change.ChannelVisibility.Value; i++)
                    channels.IncreaseChannelVisiblity();
                for (int i = 0; i > change.ChannelVisibility.Value; i--)
                    channels.DecreaseChannelVisiblity();
            }
            if (change.ReorderChannels == true)
                channels.Reorder(true);
        }

        // ───────────────────────── race-director buttons ─────────────────────────

        public IEnumerable<string> Buttons
        {
            get
            {
                ControlButtonsNode cb = layer.ControlButtons;
                if (cb == null)
                    yield break;

                Tuple<Node, string>[] buttons =
                {
                    Tuple.Create<Node, string>(cb.StartButton, "start"),
                    Tuple.Create<Node, string>(cb.StopButton, "stop"),
                    Tuple.Create<Node, string>(cb.ClearButton, "clear"),
                    Tuple.Create<Node, string>(cb.NextButton, "next"),
                    Tuple.Create<Node, string>(cb.ResumeButton, "resume"),
                    Tuple.Create<Node, string>(cb.ResetButton, "reset"),
                };
                foreach (Tuple<Node, string> b in buttons)
                {
                    if (b.Item1 != null && b.Item1.Visible)
                        yield return b.Item2;
                }
            }
        }

        public void StartRaceWithVideoCheck() { layer.StartRaceWithVideoCheck(); }
        public void StopRace() { layer.StopRace(); }
        public void EmergencyStop() { layer.EmergencyStop(); }
        public void ClearRace() { layer.Clear(); }
        public void ResumeRace() { layer.ResumeRace(); }
        public void StartStopNext() { layer.StartStopNext(); }
        public void NextRace() { layer.NextRace(false); }
        public void NextButton() { layer.NextButton(); }
        public void VideoCheck() { layer.VideoCheck(); }

        public bool HasReplay(Race race)
        {
            return layer.videoManager != null && layer.videoManager.HasReplay(race);
        }

        public void ShowReplay(Race race)
        {
            layer.TabbedMultiNode.ShowReplay(race);
        }

        public void ToggleCrashedOut(int channelGroup)
        {
            layer.ChannelsGridNode.ToggleCrashedOut(layer.EventManager.GetChannelGroup(channelGroup).ToArray());
        }

        public DateTime? NextRaceStartTime { get { return layer.AutoRunner?.NextRaceStartTime; } }

        // ───────────────────────── OBS ─────────────────────────

        private OBSRemoteControlManager Obs { get { return layer.OBSRemoteControlManager; } }

        public bool ObsEnabled { get { return Obs != null && Obs.Enabled; } }
        public bool ObsConnected { get { return Obs != null && Obs.Connected; } }
        public bool ObsAvailable { get { return Obs?.RemoteControl != null; } }

        public bool ObsActive
        {
            get { return Obs != null && Obs.Active; }
            set
            {
                if (Obs != null)
                    Obs.Active = value;
            }
        }

        public IEnumerable<string> ObsTriggers { get { return Enum.GetNames(typeof(OBSRemoteControlManager.Triggers)); } }

        public void ObsReconnect()
        {
            layer.ReloadOBSRemoteControl();
        }

        public Task<string[]> ObsList(string what)
        {
            OBSRemoteControl rc = Obs.RemoteControl;
            TaskCompletionSource<string[]> tcs = new TaskCompletionSource<string[]>(TaskCreationOptions.RunContinuationsAsynchronously);
            Action<string[]> done = items => tcs.TrySetResult(items);
            switch (what)
            {
                case "scenes": rc.GetScenes(done); break;
                case "sources": rc.GetSources(done); break;
                case "filters": rc.GetFilters(done); break;
                case "hotkeys": rc.GetHotKeys(done); break;
            }
            return tcs.Task;
        }

        public void ObsSetScene(string scene) { Obs.RemoteControl.SetScene(scene); }
        public void ObsHotkey(string name) { Obs.RemoteControl.TriggerHotKeyAction(name); }
        public void ObsSourceFilter(string source, string filter, bool enabled) { Obs.RemoteControl.SetSourceFilterEnabled(source, filter, enabled); }

        public void ObsTrigger(string trigger)
        {
            Obs.Trigger((OBSRemoteControlManager.Triggers)Enum.Parse(typeof(OBSRemoteControlManager.Triggers), trigger), true);
        }

        public AppObsConfig GetObsConfig()
        {
            OBSRemoteControlManager.OBSRemoteControlConfig c = OBSRemoteControlManager.OBSRemoteControlConfig.Load(layer.Profile);
            return new AppObsConfig
            {
                Enabled = c.Enabled,
                Host = c.Host,
                Port = c.Port,
                Password = string.IsNullOrEmpty(c.Password) ? "" : AppSettings.MaskedSecret,
                Rules = (c.RemoteControlEvents ?? new List<OBSRemoteControlManager.OBSRemoteControlEvent>()).Select(ToRule).ToList(),
            };
        }

        public void SetObsConfig(AppObsConfig config)
        {
            OBSRemoteControlManager.OBSRemoteControlConfig c = OBSRemoteControlManager.OBSRemoteControlConfig.Load(layer.Profile);
            List<OBSRemoteControlManager.OBSRemoteControlEvent> rules = (config.Rules ?? new List<AppObsRule>()).Select(FromRule).ToList();

            string sentTo = c.Host + ":" + c.Port;
            c.Enabled = config.Enabled;
            if (!string.IsNullOrWhiteSpace(config.Host))
                c.Host = config.Host.Trim();
            if (config.Port > 0)
                c.Port = config.Port;
            if (config.Password != null && config.Password != AppSettings.MaskedSecret)
                c.Password = config.Password;
            else if (!string.IsNullOrEmpty(c.Password) && sentTo != c.Host + ":" + c.Port)
                throw new ArgumentException("enter 'password' again, because the address it is sent to changed");
            c.RemoteControlEvents = rules;

            OBSRemoteControlManager.OBSRemoteControlConfig.Write(layer.Profile, c);
            layer.ReloadOBSRemoteControl();
        }

        private static AppObsRule ToRule(OBSRemoteControlManager.OBSRemoteControlEvent e)
        {
            AppObsRule r = new AppObsRule { Trigger = e.Trigger.ToString() };
            switch (e)
            {
                case OBSRemoteControlManager.OBSRemoteControlSetSceneEvent s:
                    r.Action = "scene"; r.Scene = s.SceneName; break;
                case OBSRemoteControlManager.OBSRemoteControlSourceFilterToggleEvent f:
                    r.Action = "filter"; r.Source = f.SourceName; r.Filter = f.FilterName; r.Enable = f.Enable; break;
                case OBSRemoteControlManager.OBSRemoteControlActionEvent a:
                    r.Action = "hotkeyName"; r.Hotkey = a.ActionName; break;
                case OBSRemoteControlManager.OBSRemoteControlHotKeyEvent h:
                    r.Action = "hotkeySequence"; r.Hotkey = h.HotKey.ToString(); r.Modifiers = h.Modifiers.ToString(); break;
            }
            return r;
        }

        private static OBSRemoteControlManager.OBSRemoteControlEvent FromRule(AppObsRule r)
        {
            OBSRemoteControlManager.Triggers trigger;
            if (r == null || !Enum.TryParse(r.Trigger, true, out trigger))
                throw new ArgumentException("each rule needs a valid 'trigger' (see GET /obs)");

            switch ((r.Action ?? "").ToLowerInvariant())
            {
                case "scene":
                    if (string.IsNullOrWhiteSpace(r.Scene))
                        throw new ArgumentException("a scene rule needs 'scene'");
                    return new OBSRemoteControlManager.OBSRemoteControlSetSceneEvent { Trigger = trigger, SceneName = r.Scene };
                case "filter":
                    if (string.IsNullOrWhiteSpace(r.Source) || string.IsNullOrWhiteSpace(r.Filter))
                        throw new ArgumentException("a filter rule needs 'source' and 'filter'");
                    return new OBSRemoteControlManager.OBSRemoteControlSourceFilterToggleEvent { Trigger = trigger, SourceName = r.Source, FilterName = r.Filter, Enable = r.Enable ?? true };
                case "hotkeyname":
                    if (string.IsNullOrWhiteSpace(r.Hotkey))
                        throw new ArgumentException("a hotkeyName rule needs 'hotkey'");
                    return new OBSRemoteControlManager.OBSRemoteControlActionEvent { Trigger = trigger, ActionName = r.Hotkey };
                case "hotkeysequence":
                    OBSWebsocketDotNet.Types.OBSHotkey key;
                    if (!Enum.TryParse(r.Hotkey, true, out key))
                        throw new ArgumentException("unknown OBS key '" + r.Hotkey + "'");
                    OBSRemoteControlManager.OBSRemoteControlHotKeyEvent h = new OBSRemoteControlManager.OBSRemoteControlHotKeyEvent { Trigger = trigger, HotKey = key };
                    OBSWebsocketDotNet.Types.KeyModifier[] mods = ParseModifiers(r.Modifiers);
                    if (mods.Length > 0) h.Modifier1 = mods[0];
                    if (mods.Length > 1) h.Modifier2 = mods[1];
                    if (mods.Length > 2) h.Modifier3 = mods[2];
                    return h;
                default:
                    throw new ArgumentException("a rule's 'action' is scene, filter, hotkeyName or hotkeySequence");
            }
        }

        private static OBSWebsocketDotNet.Types.KeyModifier[] ParseModifiers(string s)
        {
            if (string.IsNullOrWhiteSpace(s))
                return new OBSWebsocketDotNet.Types.KeyModifier[0];
            List<OBSWebsocketDotNet.Types.KeyModifier> mods = new List<OBSWebsocketDotNet.Types.KeyModifier>();
            foreach (string part in s.Split(new[] { ',', '+', '|', ' ' }, StringSplitOptions.RemoveEmptyEntries))
            {
                OBSWebsocketDotNet.Types.KeyModifier m;
                if (!Enum.TryParse(part, true, out m))
                    throw new ArgumentException("unknown modifier '" + part + "'");
                if (m != OBSWebsocketDotNet.Types.KeyModifier.None)
                    mods.Add(m);
            }
            return mods.Take(3).ToArray();
        }

        // ───────────────────────── settings ─────────────────────────

        private static bool NeedsRestart(PropertyInfo p)
        {
            return p.GetCustomAttribute<NeedsRestartAttribute>() != null;
        }

        public IEnumerable<AppSettingsGroup> SettingsGroups
        {
            get
            {
                Profile profile = layer.Profile;
                yield return new AppSettingsGroup
                {
                    Name = "application",
                    Summary = "Application settings (menu → Application Settings): display, sound, web server, video, race behaviour.",
                    Type = typeof(ApplicationProfileSettings),
                    Load = () => ApplicationProfileSettings.Read(profile),
                    Save = o =>
                    {
                        ApplicationProfileSettings.Write(profile, (ApplicationProfileSettings)o);
                        ApplicationProfileSettings.Initialize(profile);
                    },
                    NeedsRestart = NeedsRestart,
                    Choices = () =>
                    {
                        using (ISpeaker speaker = layer.PlatformTools.CreateSpeaker(null))
                            return new Dictionary<string, object> { { "voice", speaker?.GetVoices().ToArray() ?? new string[0] } };
                    },
                };
                yield return new AppSettingsGroup
                {
                    Name = "auto-runner",
                    Summary = "Auto runner settings (menu → Auto Runner Settings).",
                    Type = typeof(AutoRunnerConfig),
                    Load = () => AutoRunnerConfig.Load(profile),
                    Save = o =>
                    {
                        AutoRunnerConfig.Write(profile, (AutoRunnerConfig)o);
                        layer.ReloadAutoRunnerConfig();
                    },
                    NeedsRestart = NeedsRestart,
                };
                yield return new AppSettingsGroup
                {
                    Name = "event",
                    Summary = "This event's name, rules, start and track layout (menu → Event Settings).",
                    Type = typeof(SimpleEvent),
                    Load = () => new SimpleEvent(layer.EventManager.Event),
                    Save = o => SaveEvent((SimpleEvent)o),
                    LockedWhileRacing = true,
                };
                yield return new AppSettingsGroup
                {
                    Name = "points",
                    Summary = "Points for each position, and how rounds add up (menu → Points Settings).",
                    Type = typeof(PointsSettings),
                    Load = () => PointsSettings.Read(profile),
                    Save = o =>
                    {
                        PointsSettings.Write(profile, (PointsSettings)o);
                        layer.EventManager.ResultManager.PointsSettings = (PointsSettings)o;
                    },
                    LockedWhileRacing = true,
                };
                yield return new AppSettingsGroup
                {
                    Name = "theme",
                    Summary = "The desktop window's colours and pictures (menu → Theme Settings). Channel colours follow it everywhere.",
                    Type = typeof(ThemeChoice),
                    Load = () => new ThemeChoice { Theme = ApplicationProfileSettings.Read(profile).Theme is string chosen && chosen != "" ? chosen : Theme.Current?.Name },
                    Save = o =>
                    {
                        string name = ((ThemeChoice)o).Theme;
                        // It becomes a folder's path.
                        if (!Theme.Names.Contains(name))
                            throw ApiException.BadRequest("'theme' must be one of: " + string.Join(", ", Theme.Names));
                        ApplicationProfileSettings settings = ApplicationProfileSettings.Read(profile);
                        settings.Theme = name;
                        ApplicationProfileSettings.Write(profile, settings);
                        ApplicationProfileSettings.Initialize(profile);
                    },
                    NeedsRestart = p => true,
                    Choices = () => new Dictionary<string, object> { { "theme", Theme.Names } },
                };
                yield return new AppSettingsGroup
                {
                    Name = "keyboard-shortcuts",
                    Summary = "Keys for the desktop window (menu → Keyboard Shortcuts).",
                    Type = typeof(KeyboardShortcuts),
                    Load = () => KeyboardShortcuts.Read(profile),
                    Save = o => KeyboardShortcuts.Write(profile, (KeyboardShortcuts)o),
                    NeedsRestart = p => true,
                };
            }
        }

        public class ThemeChoice
        {
            public string Theme { get; set; }
        }

        // The event dialog greys these out once an event's rules are locked.
        private static bool IsLockedRule(PropertyInfo p)
        {
            return p.GetCustomAttribute<System.ComponentModel.CategoryAttribute>()?.Category == "Race Rules"
                || new[] { "MultiGP", "IsGQ", "VisibleOnline", "SyncWithFPVTrackside" }.Any(p.Name.Contains);
        }

        private void SaveEvent(SimpleEvent changed)
        {
            SimpleEvent before = new SimpleEvent(layer.EventManager.Event);
            if (before.RulesLocked && typeof(SimpleEvent).GetProperties().Where(p => p.CanRead && IsLockedRule(p)).Any(p => !Equals(p.GetValue(before), p.GetValue(changed))))
                throw ApiException.Conflict("the event's rules are locked");
            layer.SaveEventSettings(changed);
        }

        private List<AppSettingsAvailable> AvailableCameras()
        {
            VideoConfig[] used = VideoConfig.Read(layer.Profile);
            VideoConfig[] found = layer.videoManager.GetAvailableVideoSources().Where(c => !c.Matches(used)).OrderBy(c => c.DeviceName)
                .CombineVideoSources().Where(layer.videoManager.ValidDevice).ToArray();
            List<AppSettingsAvailable> available = found.Select(c => new AppSettingsAvailable { Label = c.ToStringUnique(found), Item = c })
                .Where(a => !string.IsNullOrWhiteSpace(a.Label)).ToList();

            int port = used.Where(c => c.IsRTMP).Select(c => new Uri(c.URL).Port + 1).Append(19301).Max();
            VideoConfig stream = new VideoConfig { DeviceName = "RTMP Server (" + port + ")", URL = "rtmp://0.0.0.0:" + port, FrameWork = FrameWork.FFmpeg };
            available.Add(new AppSettingsAvailable { Label = "Network stream sent to this PC (RTMP)", Item = stream });
            return available;
        }

        private Mode[] ModesOf(VideoConfig camera)
        {
            using (System.Threading.ManualResetEventSlim done = new System.Threading.ManualResetEventSlim())
            {
                Mode[] modes = new Mode[0];
                layer.videoManager.GetModes(camera, false, result =>
                {
                    modes = result.Modes;
                    done.Set();
                });
                // Asking a busy device can take a while. An empty list just means "use its default".
                return done.Wait(TimeSpan.FromSeconds(12)) ? modes : new Mode[0];
            }
        }

        private void SaveCameras(List<object> items)
        {
            VideoConfig[] cameras = items.Cast<VideoConfig>().ToArray();
            VideoConfig[] saved = VideoConfig.Read(layer.Profile);
            foreach (VideoConfig camera in cameras)
            {
                if (camera.VideoBounds == null || camera.VideoBounds.Length == 0 || camera.VideoBounds.Any(b => b == null))
                    throw ApiException.BadRequest("'videoBounds' needs at least one part of the picture");
                if (camera.VideoBounds.Select(b => b.RelativeSourceBounds).Any(r => !(r.X >= 0 && r.Y >= 0 && r.Width > 0 && r.Height > 0 && r.X + r.Width <= 1.001f && r.Y + r.Height <= 1.001f)))
                    throw ApiException.BadRequest("each part's 'relativeSourceBounds' must be inside the picture, from 0 to 1");
                if (camera.VideoMode == null)
                    throw ApiException.BadRequest("'videoMode' is required");
                CheckCommandText(camera, saved);
            }
            VideoManager.WriteDeviceConfig(layer.Profile, cameras);
            layer.MenuButton.VideoSettingsSaved();
        }

        // These end up on ffmpeg's command line, where a quote or space could add options that write files.
        // Anything already saved stays allowed.
        public static void CheckCommandText(VideoConfig camera, VideoConfig[] saved)
        {
            if (!string.IsNullOrEmpty(camera.URL) && saved.All(s => s.URL != camera.URL))
            {
                if (!Uri.TryCreate(camera.URL, UriKind.Absolute, out Uri address) || address.Scheme != "rtmp" || address.AbsoluteUri.Any(c => c == '"' || c == '\\' || char.IsWhiteSpace(c) || char.IsControl(c)))
                    throw ApiException.BadRequest("the camera's address must be a stream address starting with rtmp://");
                camera.URL = address.AbsoluteUri;
            }
            // Windows capture devices can report "Unknown subtype - <id>".
            string format = camera.VideoMode.Format ?? "";
            if (!Regex.IsMatch(format, @"^(Unknown subtype - )?[A-Za-z0-9_-]*\z") && saved.All(s => s.VideoMode?.Format != format))
                throw ApiException.BadRequest("'videoMode' must be one from the camera's choices");
        }

        private static string TestTimer(object settings)
        {
            if (settings is DummySettings dummy)
                return Random.Shared.NextDouble() * 100 >= dummy.TestConnectionFailureRatePercent ? null : "The simulated timer was set to fail";
            using (ITimingSystem timer = TimingSystemManager.CreateTimingSystem((TimingSystemSettings)settings))
            {
                try
                {
                    return timer.Connect() ? null : "No answer. Check it's switched on, and that the address and port are right";
                }
                catch (Exception e)
                {
                    Logger.TimingLog.LogException(timer, e);
                    return e.Message;
                }
                finally
                {
                    timer.Disconnect();
                }
            }
        }

        private static AppSettingsListType Timer<T>(string label) where T : TimingSystemSettings, new()
        {
            return new AppSettingsListType { Type = typeof(T), Label = label, CanTest = TimingSystemEditor.IsTestable(new T()) };
        }

        public IEnumerable<AppSettingsList> SettingsLists
        {
            get
            {
                Profile profile = layer.Profile;
                EventManager eventManager = layer.EventManager;
                yield return new AppSettingsList
                {
                    Name = "timing",
                    Summary = "Timers and split gates (menu → Timing Settings).",
                    CanAdd = true,
                    LockedWhileRacing = true,
                    Types = new List<AppSettingsListType>
                    {
                        Timer<RotorHazardSettings>("RotorHazard 4.0+"),
                        Timer<LapRFSettingsEthernet>("LapRF 8-way"),
                        Timer<LapRFSettingsUSB>("LapRF Puck"),
                        Timer<ChorusSettings>("Chorus32"),
                        Timer<VelocidroneSettings>("Velocidrone"),
                        Timer<ELRSSettings>("ELRS Backpack (race control)"),
                        Timer<Timing.Aruco.ArucoTimingSettings>("ArUco (video marker)"),
                        Timer<DummySettings>("Simulated timer"),
                    },
                    Load = () => TimingSystemSettings.Read(profile).ToList<object>(),
                    Save = items =>
                    {
                        TimingSystemManager manager = eventManager.RaceManager.TimingSystemManager;
                        manager.TimingSystemsSettings = items.Cast<TimingSystemSettings>().ToArray();
                        TimingSystemSettings.Write(profile, manager.TimingSystemsSettings);
                        manager.InitialiseTimingSystems(profile);
                        layer.TimingSettingsSaved();
                    },
                    Test = TestTimer,
                    Choices = o => new Dictionary<string, object> { { "comPort", System.IO.Ports.SerialPort.GetPortNames() } },
                };
                if (layer.PlatformTools.HasFeature(PlatformFeature.Video))
                {
                    yield return new AppSettingsList
                    {
                        Name = "cameras",
                        Summary = "Video inputs, and which part of each picture is which pilot's (menu → Video Input Settings).",
                        CanAdd = true,
                        LockedWhileRacing = true,
                        Types = new List<AppSettingsListType> { new AppSettingsListType { Type = typeof(VideoConfig), Label = "Camera" } },
                        Title = o => o.ToString(),
                        Load = () => VideoConfig.Read(profile).ToList<object>(),
                        Save = SaveCameras,
                        Available = AvailableCameras,
                        Choices = o => new Dictionary<string, object>
                        {
                            { "videoMode", ModesOf((VideoConfig)o) },
                            { "audioDevice", new[] { "None" }.Concat(layer.videoManager.GetAvailableAudioSources()).Distinct().ToArray() },
                            { "channel", eventManager.Channels.Select(c => new { value = c.ToStringShort(), id = c.ID }).ToArray() },
                        },
                    };
                }
                if (layer.SoundManager != null)
                {
                    yield return new AppSettingsList
                    {
                        Name = "sounds",
                        Summary = "What each announcement says and plays (menu → Sound Editor).",
                        Types = new List<AppSettingsListType> { new AppSettingsListType { Type = typeof(Sound.Sound), Label = "Sound" } },
                        Title = o => ((Sound.Sound)o).Key.ToString().CamelCaseToHuman(),
                        Load = () => layer.SoundManager.Sounds.OrderBy(s => s.Category).ThenBy(s => s.Key).ToList<object>(),
                        Save = items => layer.SoundManager.WriteSettings(),
                    };
                }
                yield return new AppSettingsList
                {
                    Name = "game-types",
                    Summary = "Rules for team games (menu → Game Settings).",
                    CanAdd = true,
                    NeedsRestart = true,
                    Types = new List<AppSettingsListType> { new AppSettingsListType { Type = typeof(GameType), Label = "Game type" } },
                    Title = o => o.ToString(),
                    Load = () => GameType.Read(profile).ToList<object>(),
                    Save = items => GameType.Write(profile, items.Cast<GameType>().ToArray()),
                };
                yield return new AppSettingsList
                {
                    Name = "export-columns",
                    Summary = "Columns in exported results, in order (menu → Export Column Settings).",
                    Types = new List<AppSettingsListType> { new AppSettingsListType { Type = typeof(ExportColumn), Label = "Column" } },
                    Title = o => o.ToString().CamelCaseToHuman(),
                    Load = () => ExportColumn.Read(profile).ToList<object>(),
                    Save = items =>
                    {
                        eventManager.ExportColumns = items.Cast<ExportColumn>().ToArray();
                        ExportColumn.Write(profile, eventManager.ExportColumns);
                    },
                };
            }
        }

        // ───────────────────────── commands ─────────────────────────

        // Commands only the window can run. Race, tab, scene, view and sound
        // commands come from the API itself.
        public IEnumerable<AppCommand> Commands
        {
            get
            {
                MenuButton menu = layer.MenuButton;
                PlatformTools platformTools = layer.PlatformTools;
                EventManager eventManager = layer.EventManager;
                List<AppCommand> list = new List<AppCommand>();

                // Settings dialogs (shown on the FPVTrackside screen)
                list.Add(new AppCommand("open-application-settings", "Dialogs", "Application Settings", () => menu.ShowSettingsEditor()));
                list.Add(new AppCommand("open-auto-runner-settings", "Dialogs", "Auto Runner Settings", () => menu.ShowAutoRunnerSettings()));
                list.Add(new AppCommand("open-channel-settings", "Dialogs", "Channel Settings", () => menu.ShowChannelSettings()));
                list.Add(new AppCommand("open-export-settings", "Dialogs", "Export Column Settings", () => menu.ShowExportSettings()));
                list.Add(new AppCommand("open-event-settings", "Dialogs", "Event Settings", layer.EventEditor));
                list.Add(new AppCommand("open-game-settings", "Dialogs", "Game Settings", () => menu.ShowGameTypeEditor()));
                list.Add(new AppCommand("open-keyboard-shortcuts", "Dialogs", "Keyboard Shortcuts", () => menu.ShowKeyboardShortcuts()));
                list.Add(new AppCommand("open-obs-settings", "Dialogs", "OBS Remote Control Settings", () => menu.ShowOBSRemoteControlSettings()));
                list.Add(new AppCommand("open-points-settings", "Dialogs", "Points Settings", () => menu.ShowPointsSettings(), true));
                list.Add(new AppCommand("open-sound-editor", "Dialogs", "Sound Editor", () => menu.ShowSoundsSettings()));
                list.Add(new AppCommand("open-theme-settings", "Dialogs", "Theme Settings", () => menu.ShowThemeSettings(), true));
                list.Add(new AppCommand("open-timing-settings", "Dialogs", "Timing Settings", () => menu.ShowTimingSettings(), true));
                if (platformTools.HasFeature(PlatformFeature.Video))
                    list.Add(new AppCommand("open-video-settings", "Dialogs", "Video Input Settings", () => menu.ShowVideoSettings()));
                list.Add(new AppCommand("open-youtube-chapters", "Dialogs", "YouTube Chapters", () => menu.ShowChapterMarkerDialog()));

                // Web pages, opened in the browser on the FPVTrackside machine
                list.Add(new AppCommand("open-web-page", "Web", "Open the local web page", () => menu.OpenWebServer()));
                list.Add(new AppCommand("open-seeder", "Web", "Open the Seeder web app", () => menu.OpenWebServer("seeder/")));
                list.Add(new AppCommand("open-api-console", "Web", "Open the API console", () => menu.OpenWebServer("api/v1/docs")));
                list.Add(new AppCommand("open-web-users", "Web", "Open the web users page", () => menu.OpenWebServer("seeder/users")));

                // New windows
                if (platformTools.HasFeature(PlatformFeature.SecondaryWindow) && layer.LayerStack.Game is BaseGame game)
                {
                    KeyboardShortcuts keys = layer.KeyMapper;
                    list.Add(new AppCommand("window-log", "Windows", "Open the log in a new window", () => game.QuickLaunchWindow<LogNode>(eventManager, keys)));
                    list.Add(new AppCommand("window-event-status", "Windows", "Open Event Status in a new window", () => game.QuickLaunchWindow<EventStatusNodeTopBar>(eventManager, keys)));
                    list.Add(new AppCommand("window-lap-count", "Windows", "Open Lap Count in a new window", () => game.QuickLaunchWindow<LapCountSummaryNode>(eventManager, keys)));
                    list.Add(new AppCommand("window-lap-records", "Windows", "Open Lap Records in a new window", () => game.QuickLaunchWindow<LapRecordsSummaryNode>(eventManager, keys)));
                    list.Add(new AppCommand("window-channel-list", "Windows", "Open the pilot channel list in a new window", () => game.QuickLaunchWindow<PilotChanelList>(eventManager, keys)));
                    list.Add(new AppCommand("window-points", "Windows", "Open Points in a new window", () => game.QuickLaunchWindow<PointsSummaryNode>(eventManager, keys)));
                    list.Add(new AppCommand("window-replay", "Windows", "Open Replay in a new window", () => game.QuickLaunchWindow<ReplayNode>(eventManager, keys)));
                    list.Add(new AppCommand("window-rounds", "Windows", "Open Rounds in a new window", () => game.QuickLaunchWindow<UI.Nodes.Rounds.RoundsNode>(eventManager, keys)));
                }

                // Data
                list.Add(new AppCommand("delete-all-races", "Data", "Delete every round and race in the event (menu → Delete from event; no confirmation)", () => menu.DeleteAllRaceData(), true));
                list.Add(new AppCommand("delete-all-pilots", "Data", "Take every pilot off the event (menu → Delete from event; no confirmation)", () => menu.RemoveAllPilots(), true));
                list.Add(new AppCommand("copy-results", "Data", "Copy the results to the FPVTrackside machine's clipboard", () => platformTools.Clipboard.SetText(eventManager.GetResultsText(ApplicationProfileSettings.Instance.Units, ApplicationProfileSettings.Instance.ExportDecimalPlaces).ToTSV())));
                list.Add(new AppCommand("paste-pilots", "Data", "Add pilots from the FPVTrackside machine's clipboard", () => eventManager.AddPilotsFromLines(platformTools.Clipboard.GetLines())));

                return list;
            }
        }

        // ───────────────────────── leaving the event ─────────────────────────

        public void AddEvent(Event newEvent)
        {
            EventStore.Add(newEvent, layer.Profile);
        }

        public bool SavePilotPhoto(Pilot pilot, byte[] image) { return PilotPhotoStore.Save(pilot, image); }

        public void OpenEvent(Guid eventId)
        {
            if (layer.LayerStack.Game is BaseGame game)
                game.Restart(new Event { ID = eventId });
        }

        public void BackToEventSelector()
        {
            layer.BackToEventSelector();
        }

        public void Restart()
        {
            if (layer.LayerStack.Game is BaseGame game)
                game.Restart(layer.EventManager.Event);
        }
    }
}
