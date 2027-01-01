using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.Intrinsics.X86;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Timers;
using Timing.Aruco;
using Timing.Chorus;
using Timing.ELRS;
using Timing.ImmersionRC;
using Timing.RotorHazard;
using Timing.Velocidrone;
using Tools;

namespace Timing
{
    public delegate void TimingSystemDetectionEventDelegate(TimingSystemType type, int timingSystem, int frequency, DateTime time, bool isLapEnd, int peak);

    public class TimingSystemManager : IDisposable
    {
        protected bool detectionRunning;

        private Thread connector;
        private readonly Dictionary<ITimingSystem, Task<bool>> connecting = new Dictionary<ITimingSystem, Task<bool>>();
        private readonly HashSet<ITimingSystem> toRestart = new HashSet<ITimingSystem>();
        private Dictionary<ITimingSystem, ListeningFrequency[]> frequenciesOf = new Dictionary<ITimingSystem, ListeningFrequency[]>();
        private StartMetaData lastStart;
        private bool disposing;

        public event Action<int> OnConnected;
        public event System.Action OnDisconnected;

        public event System.Action<ITimingSystem> OnDataReceived;
        public event System.Action OnDataSent;

        public event System.Action OnInitialise;

        public event TimingSystemDetectionEventDelegate DetectionEvent;
        public event MarshallEventDelegate MarshallEvent;

        public event Action RaceStartRequest;
        public event Action RaceStopRequest;

        public ITimingSystem[] PrimeSystems { get; private set; }
        public ITimingSystem[] SplitSystems { get; private set; }
        public IRaceControlTimingSystem[] RaceControlSystems { get; private set; }

        public IEnumerable<ITimingSystem> TimingSystems
        {
            get
            {
                return PrimeSystems.Union(SplitSystems);
            }
        }

        public IEnumerable<ITimingSystem> AllSystems
        {
            get
            {
                return TimingSystems.Union(RaceControlSystems.Cast<ITimingSystem>());
            }
        }

        public IEnumerable<ITimingSystem> TimingSystemsSectorOrder
        {
            get
            {
                foreach (ITimingSystem timingSystem in SplitSystems)
                    yield return timingSystem;

                foreach (ITimingSystem timingSystem in PrimeSystems)
                    yield return timingSystem;
            }
        }

        public bool Connected
        {
            get
            {
                if (!TimingSystems.Any()) return false;
                return TimingSystems.All(t => t.Connected);
            }
        }

        public int ConnectedCount
        {
            get
            {
                if (!TimingSystems.Any()) return 0;

                return TimingSystems.Where(t => t.Connected).Count();
            }
        }

        public TimingSystemSettings[] TimingSystemsSettings { get; set; }

        public int SplitsPerLap { get { return SplitSystems.Length + 1; } }

        public bool HasDummyTiming { get { return TimingSystems.All(r => r is DummyTimingSystem) && ConnectedCount > 0; } }

        public int TimingSystemCount { get { return TimingSystems.Count(); } }

        public bool HasSpectrumAnalyser { get; private set; }
        public bool IsDetecting { get { return detectionRunning; } }

        public int MaxPilots
        {
            get
            {
                if (PrimeSystems != null && PrimeSystems.Any())
                {
                    return PrimeSystems.Sum(r => r.MaxPilots);
                }
                return 0;
            }
        }

        public ListeningFrequency[] LastListeningFrequencies { get; private set; }

        public TimingSystemManager(Profile profile)
        {
            PrimeSystems = new ITimingSystem[0];
            SplitSystems = new ITimingSystem[0];
            RaceControlSystems = new IRaceControlTimingSystem[0];
            LastListeningFrequencies = new ListeningFrequency[0];

            InitialiseTimingSystems(profile);
        }


        public void ClearTimingSystems()
        {
            Logger.TimingLog.LogCall(this);

            foreach (ITimingSystem timingSystem in AllSystems)
            {
                timingSystem.Dispose();
            }
            PrimeSystems = new ITimingSystem[0];
            SplitSystems = new ITimingSystem[0];
            RaceControlSystems = new IRaceControlTimingSystem[0];

            HasSpectrumAnalyser = false;
        }

        public void InitialiseTimingSystems(Profile profile)
        {
            Logger.TimingLog.LogCall(this);

            if (AllSystems.Any())
            {
                ClearTimingSystems();
            }

            HasSpectrumAnalyser = false;

            TimingSystemsSettings = TimingSystemSettings.Read(profile);

            ITimingSystem[] allSystems = CreateTimingSystems().ToArray();
            RaceControlSystems = allSystems.OfType<IRaceControlTimingSystem>().ToArray();
            ITimingSystem[] timingSystems = allSystems.Except(RaceControlSystems.Cast<ITimingSystem>()).ToArray();

            foreach (ITimingSystem timingSystem in timingSystems)
            {
                timingSystem.OnDetectionEvent += OnDetectionEvent;
                timingSystem.OnMarshallEvent += OnMarshallEvent;

                if (timingSystem is ITimingSystemWithRSSI)
                {
                    HasSpectrumAnalyser = true;
                }
            }

            foreach (IRaceControlTimingSystem raceControlSystem in RaceControlSystems)
            {
                raceControlSystem.OnRaceStartRequest += () => RaceStartRequest?.Invoke();
                raceControlSystem.OnRaceStopRequest += () => RaceStopRequest?.Invoke();
            }

            if (timingSystems.Length > 1)
            {
                PrimeSystems = timingSystems.Where(r => r.Settings.Role == TimingSystemRole.Primary).ToArray();
                SplitSystems = timingSystems.Where(r => r.Settings.Role == TimingSystemRole.Split).ToArray();
            }
            else
            {
                PrimeSystems = timingSystems.ToArray();
                SplitSystems = new ITimingSystem[0];
            }

            detectionRunning = false;

            OnInitialise?.Invoke();
        }

        private IEnumerable<ITimingSystem> CreateTimingSystems()
        {
            Logger.TimingLog.LogCall(this);
            foreach (TimingSystemSettings settings in TimingSystemsSettings)
            {
                ITimingSystem timingSystem = CreateTimingSystem(settings);
                if (timingSystem != null)
                {
                    yield return timingSystem;
                }
            }
        }

        public static ITimingSystem CreateTimingSystem(TimingSystemSettings settings)
        {
            ITimingSystem timingSystem = null;

            if (settings is LapRFSettingsEthernet)
                timingSystem = new LapRFTimingEthernet();

            else if (settings is LapRFSettingsUSB)
                timingSystem = new LapRFTimingUSB();

            else if (settings is DummySettings)
                timingSystem = new DummyTimingSystem();

            else if (settings is ELRSSettings)
                timingSystem = new ELRSTimingSystem();

            else if (settings is RotorHazardSettings)
                timingSystem = new RotorHazardTimingSystem();

            else if (settings is ChorusSettings)
                timingSystem = new ChorusTiming();

            else if (settings is VelocidroneSettings)
                timingSystem = new VelocidroneTimingSystem();

            else if (settings is ArucoTimingSettings)
                timingSystem = new ArucoTimingSystem();

            if (timingSystem != null)
            {
                timingSystem.Settings = settings;
            }

            return timingSystem;
        }

        public virtual void Dispose()
        {
            disposing = true;
            if (connector != null)
            {
                connector.Join();
                connector = null;
                Task.WaitAll(connecting.Values.ToArray(), TimeSpan.FromSeconds(10));
            }

            if (detectionRunning)
            {
                EndDetection(EndDetectionType.Normal);
            }

            Disconnect();
        }

        private void MaintainConnection()
        {
            bool lastLoopState = false;
            while (!disposing)
            {
                try
                {
                    // used to be sleep 1000, but this closes with dispose faster.
                    for (int i = 0; i < 10 && !disposing; i++)
                    {
                        Thread.Sleep(100);
                    }

                    if (!AllSystems.Any() || disposing)
                        continue;

                    int newlyConnected = 0;

                    // Each on its own, so one that is switched off doesn't hold up the others.
                    foreach (ITimingSystem timingSystem in AllSystems.Where(t => !t.Connected && !connecting.ContainsKey(t)).ToArray())
                    {
                        connecting[timingSystem] = Task.Run(() => TryConnect(timingSystem));
                    }
                    Task.WaitAll(connecting.Values.ToArray(), TimeSpan.FromMilliseconds(250));

                    foreach (ITimingSystem timingSystem in connecting.Where(c => c.Value.IsCompleted).Select(c => c.Key).ToArray())
                    {
                        connecting.Remove(timingSystem, out Task<bool> attempt);
                        if (!attempt.Result)
                            continue;

                        if (!AllSystems.Contains(timingSystem))
                        {
                            timingSystem.Disconnect();
                            continue;
                        }

                        if (!(timingSystem is IRaceControlTimingSystem))
                        {
                            newlyConnected++;
                            lastLoopState = true;
                            toRestart.Add(timingSystem);
                        }
                        Logger.TimingLog.Log(this, "Connected", timingSystem, Logger.LogType.Notice);

                        timingSystem.OnConnected(detectionRunning);
                    }

                    if (!detectionRunning)
                    {
                        toRestart.Clear();
                    }
                    toRestart.RemoveWhere(t => !AllSystems.Contains(t) || t.Connected && RestartDetection(t));

                    if (newlyConnected > 0)
                    {
                        OnConnected?.Invoke(newlyConnected);
                    }

                    bool primesConnected = PrimeSystems.All(t => t.Connected);

                    if (lastLoopState != primesConnected && !primesConnected)
                    {
                        foreach (ITimingSystem prime in PrimeSystems.Where(r => !r.Connected))
                        {
                            Logger.TimingLog.Log(this, "Disconnected", prime, Logger.LogType.Notice);
                        }
                        OnDisconnected?.Invoke();
                    }

                    lastLoopState = primesConnected;
                }
                catch (Exception e) 
                {
                    Logger.TimingLog.LogException(this, e);
                }
            }
        }

        private bool TryConnect(ITimingSystem timingSystem)
        {
            try
            {
                return timingSystem.Connect();
            }
            catch (Exception e)
            {
                Logger.TimingLog.LogException(this, e);
                return false;
            }
        }

        // For a timer that came back during a race. The others are left alone, as they are still timing.
        private bool RestartDetection(ITimingSystem timingSystem)
        {
            try
            {
                Logger.TimingLog.Log(this, "Starting detection again", timingSystem, Logger.LogType.Notice);

                DateTime now = DateTime.Now;
                if (!timingSystem.SetListeningFrequencies(frequenciesOf.GetValueOrDefault(timingSystem) ?? new ListeningFrequency[0])
                    || !timingSystem.StartDetection(ref now, lastStart))
                    return false;

                if (!detectionRunning)
                    timingSystem.EndDetection(EndDetectionType.Abort);
                return true;
            }
            catch (Exception e)
            {
                Logger.TimingLog.LogException(this, e);
                return false;
            }
        }

        public bool StartDetection(ref DateTime start)
        {
            return StartDetection(ref start, new StartMetaData(Guid.Empty, 0, 0, "", ""));
        }

        public bool StartDetection(ref DateTime start, StartMetaData startMetaData)
        {
            Logger.TimingLog.LogCall(this);

            if (PrimeSystems == null || !PrimeSystems.Any())
                return false;

            lastStart = startMetaData;
            detectionRunning = true;
            OnDataSent?.Invoke();

            bool startedDetection = true;
            foreach (ITimingSystem prime in PrimeSystems)
            {
                try
                {
                    startedDetection &= prime.StartDetection(ref start, startMetaData);
                    if (startedDetection)
                    {
                        OnDataReceived?.Invoke(prime);
                    }
                }
                catch (Exception e) 
                {
                    Logger.TimingLog.LogException(this, e);
                    startedDetection = false;
                }
            }

            DateTime auxStart = start;

            if (startedDetection)
            {
                foreach (ITimingSystem aux in SplitSystems)
                {
                    try
                    {
                        if (aux.StartDetection(ref auxStart, startMetaData))
                        {
                            OnDataReceived?.Invoke(aux);
                        }
                    }
                    catch (Exception e) 
                    {
                        Logger.TimingLog.LogException(this, e);
                    }
                }
                return true;
            }
            else
            {
                foreach (ITimingSystem ts in TimingSystems)
                {
                    try
                    {
                        ts.EndDetection(EndDetectionType.Abort);
                    }
                    catch (Exception e)
                    {
                        Logger.TimingLog.LogException(this, e);
                        startedDetection = false;
                    }
                }

                detectionRunning = false;
                return false;
            }
        }

        public void EndDetection(EndDetectionType type)
        {
            Logger.TimingLog.LogCall(this);

            detectionRunning = false;
            OnDataSent?.Invoke();

            foreach (ITimingSystem timingSystem in TimingSystems)
            {
                try
                {
                    if (timingSystem.EndDetection(type))
                    {
                        OnDataReceived?.Invoke(timingSystem);
                    }
                }
                catch (Exception e)
                {
                    Logger.TimingLog.LogException(this, e);
                }
            }
        }

        public void Connect()
        {
            if (connector == null)
            {
                connector = new Thread(MaintainConnection);
                connector.Name = "Maintain Connection";
                connector.Start();
            }
        }

        public void SetEventMetaData(EventMetaData eventMetaData)
        {
            foreach (IEventAware timingSystem in AllSystems.OfType<IEventAware>())
            {
                timingSystem.SetEventMetaData(eventMetaData);
            }
        }

        public void RaceReset(Guid raceId)
        {
            foreach (IRaceResetAware timingSystem in AllSystems.OfType<IRaceResetAware>())
            {
                timingSystem.RaceReset(raceId);
            }
        }

        public void Disconnect()
        {
            OnDataSent?.Invoke();
            foreach (ITimingSystem timingSystem in AllSystems)
            {
                try
                {
                    if (timingSystem.Disconnect())
                    {
                        OnDataReceived?.Invoke(timingSystem);
                    }
                }
                catch (Exception e)
                {
                    Logger.TimingLog.LogException(this, e);
                }
            }
        }

        private void OnMarshallEvent(ITimingSystem timingSystem, MarshalData marshalData)
        {
            Logger.TimingLog.LogCall(this, marshalData.RaceID, marshalData.PilotID);
            OnDataReceived?.Invoke(timingSystem);

            MarshallEvent?.Invoke(timingSystem, marshalData);
        }

        protected void OnDetectionEvent(ITimingSystem timingSystem, int frequency, DateTime time, int peak)
        {
            Logger.TimingLog.LogCall(this, frequency, time.ToLogFormat(), peak);

            OnDataReceived?.Invoke(timingSystem);

            // A lone timer ends laps whatever its role, and several that share the channels all end them as the first does.
            bool isLapEnd = PrimeSystems.Contains(timingSystem);
            int index = isLapEnd ? 0 : GetIndex(timingSystem);

            DetectionEvent?.Invoke(timingSystem.Type, index, frequency, time, isLapEnd, peak);
        }


        // 0 Primary, 1,2,3 etc secondary. 
        public int GetIndex(ITimingSystem timingSystem)
        {
            int index = 0;

            foreach (ITimingSystem t in PrimeSystems)
            {
                if (t == timingSystem)
                {
                    return index;
                }
                index++;
            }

            foreach (ITimingSystem t in SplitSystems)
            {
                if (t == timingSystem)
                {
                    return index;
                }
                index++;
            }
            return index;
        }

        // pilotsOnly is for a change of pilots during a race: timers that go by channel then carry on as they are.
        public bool SetListeningFrequencies(IEnumerable<ListeningFrequency> newFrequencies, bool pilotsOnly = false)
        {
            if (PrimeSystems.Length == 0)
                return false;

            try
            {
                ListeningFrequency[] ordered = newFrequencies.Distinct().OrderBy(i => i.Frequency).ToArray();

                LastListeningFrequencies = ordered;
                Dictionary<ITimingSystem, ListeningFrequency[]> assigned = SplitSystems.ToDictionary(s => s, s => ordered);

                Logger.TimingLog.LogCall(this, string.Join(", ", ordered.Select(r => r.ToString())));

                // Split the listening frequencies into as many groups as there are primary systems...
                IEnumerable<IEnumerable<ListeningFrequency>> splits = ordered.Split(PrimeSystems.Length);

                bool setOk = true;

                int index = 0;
                foreach (IEnumerable<ListeningFrequency> split in splits)
                {
                    IEnumerable<ListeningFrequency> orderedSplit = split.OrderBy(i => i.Frequency);

                    ITimingSystem prime = PrimeSystems[index];
                    if (prime == null)
                        return false;

                    assigned[prime] = orderedSplit.ToArray();
                    index++;
                    if (pilotsOnly && prime is not IPilotAware)
                        continue;

                    OnDataSent?.Invoke();

                    Logger.TimingLog.Log(this, prime.ToString() + ".SetFrequencies ", string.Join(", ", orderedSplit.Select(r => r.ToString())));
                    setOk &= prime.SetListeningFrequencies(orderedSplit);
                    
                    if (setOk)
                    {
                        OnDataReceived?.Invoke(prime);
                    }
                }
                frequenciesOf = assigned;

                if (setOk)
                {
                    foreach (ITimingSystem aux in SplitSystems.Where(s => !pilotsOnly || s is IPilotAware))
                    {
                        Logger.TimingLog.Log(this, aux.ToString() + ".SetFrequencies ", string.Join(", ", ordered.Select(r => r.ToString())));
                        if (aux.SetListeningFrequencies(ordered))
                        {
                            OnDataReceived?.Invoke(aux);
                        }
                    }

                    return true;
                }
                else
                {
                    return false;
                }
            }
            catch (Exception e)
            {
                Logger.TimingLog.LogException(this, e);
                return false;
            }
        }

        public IEnumerable<RSSI> GetRSSI()
        {
            foreach (ITimingSystemWithRSSI timingSystem in TimingSystems.OfType<ITimingSystemWithRSSI>())
            {
                foreach (RSSI rssi in timingSystem.GetRSSI())
                {
                    yield return rssi;
                }
            }
        }
    }
}
