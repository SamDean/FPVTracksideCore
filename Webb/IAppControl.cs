using RaceLib;
using System;
using System.Collections.Generic;
using System.Reflection;
using System.Threading.Tasks;

namespace Webb
{
    // Opens an event. All the REST API can ask of the event selection screen;
    // the event screen does the rest of IAppControl too.
    public interface IEventOpener
    {
        // Disposes the web server, so the API calls it after the response has gone.
        void OpenEvent(Guid eventId);

        // Saves a new event, ready to open. Fills in the default channels when it has none.
        void AddEvent(Event newEvent);
    }

    // What the REST API needs from the FPVTrackside window: the things only the
    // UI can do. Implemented in UI by EventLayerAppControl; every member is
    // called on the UI thread and does what the matching button, menu item or
    // shortcut does. Name matching, checks and errors are the API's job
    // (Webb/Api/AppApi.cs), so names passed in here are exact.
    public interface IAppControl : IEventOpener
    {
        // Tabs, by their button text, in order.
        IEnumerable<AppTabInfo> Tabs { get; }
        string CurrentTab { get; }
        void ShowTab(string tab);

        // The Live tab's scenes (SceneManagerNode.Scenes names).
        IEnumerable<string> Scenes { get; }
        string CurrentScene { get; }
        void ShowLive();
        void ShowScene(string scene);
        void ShowCommentators();

        AppView View { get; }
        void SetView(AppViewChange change);

        // The race-director buttons currently shown (start, stop, clear…).
        IEnumerable<string> Buttons { get; }

        void StartRaceWithVideoCheck();
        void StopRace();
        void EmergencyStop();
        void ClearRace();
        void ResumeRace();
        void StartStopNext();
        void NextRace();
        // The Next button: back to the last finished race when none is
        // selected, otherwise the next race that hasn't been run.
        void NextButton();
        void VideoCheck();

        bool HasReplay(Race race);
        void ShowReplay(Race race);
        void ToggleCrashedOut(int channelGroup);

        // When the auto runner will start the next race (null without one).
        DateTime? NextRaceStartTime { get; }

        // Starts or keeps sending the event's cameras to browsers, and says where each channel's picture is.
        // allCameras includes those no channel uses, for setting them up.
        AppLiveVideo WatchVideo(bool allCameras);
        VideoViewers VideoViewers { get; }

        // As chosen in the settings, for tables to take away.
        Units Units { get; }
        int ExportDecimalPlaces { get; }

        // OBS remote control. ObsAvailable is false when it's switched off.
        bool ObsEnabled { get; }
        bool ObsConnected { get; }
        bool ObsAvailable { get; }
        bool ObsActive { get; set; }
        IEnumerable<string> ObsTriggers { get; }
        void ObsReconnect();
        Task<string[]> ObsList(string what);
        void ObsSetScene(string scene);
        void ObsTrigger(string trigger);
        void ObsHotkey(string name);
        void ObsSourceFilter(string source, string filter, bool enabled);
        AppObsConfig GetObsConfig();
        // Throws ArgumentException for a rule it can't use.
        void SetObsConfig(AppObsConfig config);

        IEnumerable<AppSettingsGroup> SettingsGroups { get; }

        // Settings that are lists of things: timers, sounds…
        IEnumerable<AppSettingsList> SettingsLists { get; }

        // Commands only the window can run: dialogs, new windows, web pages
        // and data. The API adds race, tab, scene, view and sound commands.
        IEnumerable<AppCommand> Commands { get; }

        // Saves a picture and points the pilot at it, without storing the pilot. False if it isn't a picture.
        bool SavePilotPhoto(Pilot pilot, byte[] image);

        // Leaving the event. These dispose the web server, so the API calls
        // them after the response has gone (as with OpenEvent).
        void BackToEventSelector();
        void Restart();
    }

    public class AppLiveVideo
    {
        public int Port { get; set; }
        public List<AppChannelVideo> Channels { get; set; }
        public List<AppCamera> Cameras { get; set; }
    }

    public class AppCamera
    {
        // The camera's key in the cameras settings list.
        public int Key { get; set; }
        public string Name { get; set; }
        public string Path { get; set; }
        public bool Connected { get; set; }
        public bool Recording { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public float FrameRate { get; set; }
        public bool Mirrored { get; set; }
    }

    public class AppChannelVideo
    {
        public Guid ChannelId { get; set; }
        public string Path { get; set; }
        public float X { get; set; }
        public float Y { get; set; }
        public float Width { get; set; }
        public float Height { get; set; }
        public bool Mirrored { get; set; }
    }

    public enum VideoViewers
    {
        Everyone,
        SignedIn,
        ThisComputer
    }

    public class AppView
    {
        public bool PilotListVisible { get; set; }
        public bool WormVisible { get; set; }
        public bool LapsVisible { get; set; }
        public bool SubtitlesEnabled { get; set; }
        public bool AutoRunnerPaused { get; set; }
        public string AutoRunnerState { get; set; }
        public double? AutoRunnerTimerSeconds { get; set; }
    }

    public class AppSettingsGroup
    {
        public string Name { get; set; }
        public string Summary { get; set; }
        public Type Type { get; set; }
        public Func<object> Load { get; set; }
        public Action<object> Save { get; set; }
        public Func<PropertyInfo, bool> NeedsRestart { get; set; }
        public bool LockedWhileRacing { get; set; }

        // As AppSettingsList.Choices.
        public Func<Dictionary<string, object>> Choices { get; set; }
    }

    public class AppSettingsList
    {
        public string Name { get; set; }
        public string Summary { get; set; }

        // False for a fixed set, like the sounds: items can be changed but not added or removed.
        public bool CanAdd { get; set; }
        public bool NeedsRestart { get; set; }
        public bool LockedWhileRacing { get; set; }
        public List<AppSettingsListType> Types { get; set; }
        public Func<List<object>> Load { get; set; }
        public Action<List<object>> Save { get; set; }

        // Null to use the type's label.
        public Func<object, string> Title { get; set; }

        // Tries an item out without saving it, such as connecting to a timer. Null when there's nothing to try.
        // Runs off the UI thread. Returns null when it worked, otherwise what went wrong.
        public Func<object, string> Test { get; set; }

        // Things on this PC that could be added, such as cameras plugged in. Null when new items start
        // from a type. Can take seconds, so runs off the UI thread.
        public Func<List<AppSettingsAvailable>> Available { get; set; }

        // What an item's fields can be set to, by field name, where only the PC knows: video modes,
        // serial ports. Can take seconds, so runs off the UI thread.
        public Func<object, Dictionary<string, object>> Choices { get; set; }
    }

    public class AppSettingsAvailable
    {
        public string Label { get; set; }
        public object Item { get; set; }
    }

    public class AppSettingsListType
    {
        public string Label { get; set; }
        public Type Type { get; set; }
        public bool CanTest { get; set; }
    }

    public class AppCommand
    {
        public string Name { get; set; }
        public string Group { get; set; }
        public string Summary { get; set; }
        public bool RaceControl { get; set; }
        public Action Run { get; set; }

        public AppCommand(string name, string group, string summary, Action run, bool raceControl = false)
        {
            Name = name;
            Group = group;
            Summary = summary;
            Run = run;
            RaceControl = raceControl;
        }
    }

    public class AppState
    {
        public string Tab { get; set; }
        public List<AppTabInfo> Tabs { get; set; }
        public string Scene { get; set; }
        public List<string> Scenes { get; set; }
        public bool PilotListVisible { get; set; }
        public bool WormVisible { get; set; }
        public bool LapsVisible { get; set; }
        public bool SubtitlesEnabled { get; set; }
        public bool MuteTts { get; set; }
        public bool MuteWav { get; set; }
        public bool AutoRunnerPaused { get; set; }
        public string AutoRunnerState { get; set; }
        public double? AutoRunnerTimerSeconds { get; set; }
        public bool ReplayAvailable { get; set; }
        public bool RaceRunning { get; set; }
        public List<string> Buttons { get; set; }
        public List<AppTimingSystem> TimingSystems { get; set; }
        public AppObsState Obs { get; set; }
    }

    public class AppTabInfo
    {
        public string Name { get; set; }
        public bool Enabled { get; set; }
        public bool Visible { get; set; }
    }

    public class AppTimingSystem
    {
        public string Type { get; set; }
        public string Name { get; set; }
        public bool Connected { get; set; }
        public string Status { get; set; }
    }

    // A partial change: null leaves a setting as it is.
    public class AppViewChange
    {
        public bool? PilotListVisible { get; set; }
        public bool? WormVisible { get; set; }
        public bool? LapsVisible { get; set; }
        public bool? SubtitlesEnabled { get; set; }
        public bool? MuteTts { get; set; }
        public bool? MuteWav { get; set; }
        public bool? AutoRunnerPaused { get; set; }
        public double? AutoRunnerAddSeconds { get; set; }
        public int? ChannelVisibility { get; set; }
        public bool? ReorderChannels { get; set; }
    }

    public class AppObsState
    {
        public bool Enabled { get; set; }
        public bool Connected { get; set; }
        public bool Active { get; set; }
        public List<string> Triggers { get; set; }
    }

    public class AppObsChange
    {
        public bool? Active { get; set; }
        public bool? Reconnect { get; set; }
    }

    public class AppObsConfig
    {
        public bool Enabled { get; set; }
        public string Host { get; set; }
        public int Port { get; set; }
        public string Password { get; set; }
        public List<AppObsRule> Rules { get; set; }
    }

    // One "when this happens in FPVTrackside, do that in OBS" rule.
    public class AppObsRule
    {
        public string Trigger { get; set; }
        public string Action { get; set; }   // scene | filter | hotkeyName | hotkeySequence
        public string Scene { get; set; }
        public string Source { get; set; }
        public string Filter { get; set; }
        public bool? Enable { get; set; }
        public string Hotkey { get; set; }
        public string Modifiers { get; set; }
    }

    public class AppSettingsInfo
    {
        public string Name { get; set; }
        public string Summary { get; set; }
        public bool LockedWhileRacing { get; set; }
        public List<AppSettingField> Fields { get; set; }
    }

    public class AppSettingsListInfo
    {
        public string Name { get; set; }
        public string Summary { get; set; }
        public bool CanAdd { get; set; }

        // New items come from GET /settings-lists/{list}/available.
        public bool AddsFromAvailable { get; set; }
        public bool NeedsRestart { get; set; }
        public bool LockedWhileRacing { get; set; }
        public List<AppSettingsListTypeInfo> Types { get; set; }
    }

    public class AppSettingsListTypeInfo
    {
        public string Name { get; set; }
        public string Label { get; set; }
        public bool CanTest { get; set; }
        public List<AppSettingField> Fields { get; set; }

        // The values a new one starts with.
        public object Defaults { get; set; }
    }

    public class AppSettingsListItems
    {
        public string Revision { get; set; }
        public List<AppSettingsListItem> Items { get; set; }
    }

    public class AppSettingsListItem
    {
        public int? Key { get; set; }

        // For a new item: which available thing it is.
        public string From { get; set; }
        public string Type { get; set; }
        public string Title { get; set; }
        public Newtonsoft.Json.Linq.JObject Values { get; set; }
    }

    public class AppSettingsTestResult
    {
        public bool Ok { get; set; }
        public string Problem { get; set; }
    }

    public class AppSettingField
    {
        public string Name { get; set; }
        public string Label { get; set; }
        public string Category { get; set; }
        public string Type { get; set; }
        public List<string> Values { get; set; }
        public bool NeedsRestart { get; set; }
        public bool ReadOnly { get; set; }
    }

    public class AppSettingsResult
    {
        public object Settings { get; set; }
        public List<string> Changed { get; set; }
        public bool NeedsRestart { get; set; }
    }

    public class AppCommandInfo
    {
        public string Name { get; set; }
        public string Group { get; set; }
        public string Summary { get; set; }
        public bool RaceControl { get; set; }
    }
}
