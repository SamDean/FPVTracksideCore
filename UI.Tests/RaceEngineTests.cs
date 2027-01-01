using RaceLib;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Timing;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class RaceEngineTests
    {
        private class FakeTimer : ITimingSystem
        {
            public TimingSystemType Type => TimingSystemType.Test;
            public bool Connected { get; set; }
            public TimeSpan ConnectTakes, StartTakes;
            public int Starts, Stops, FailStarts;
            public List<int> Frequencies = new List<int>();
            public TimingSystemSettings Settings { get; set; } = new DummySettings();
            public int MaxPilots => 8;
            public string Name => "Fake";
            public IEnumerable<StatusItem> Status => Enumerable.Empty<StatusItem>();
            public event DetectionEventDelegate OnDetectionEvent;
            public event MarshallEventDelegate OnMarshallEvent { add { } remove { } }

            public bool Connect() { Thread.Sleep(ConnectTakes); return Connected = true; }
            public bool Disconnect() { Connected = false; return true; }
            public bool SetListeningFrequencies(IEnumerable<ListeningFrequency> f) { Frequencies = f.Select(x => x.Frequency).ToList(); return true; }
            public bool StartDetection(ref DateTime time, StartMetaData data) { Thread.Sleep(StartTakes); Starts++; return FailStarts-- <= 0; }
            public bool EndDetection(EndDetectionType type) { Stops++; return true; }
            public void OnConnected(bool raceRunning) { }
            public void Dispose() { }
            public void Pass(int frequency) { OnDetectionEvent?.Invoke(this, frequency, DateTime.Now, 100); }
        }

        private static void Use(TimingSystemManager manager, params FakeTimer[] timers)
        {
            manager.ClearTimingSystems();
            typeof(TimingSystemManager).GetProperty(nameof(TimingSystemManager.PrimeSystems)).SetValue(manager, timers.ToArray<ITimingSystem>());
            foreach (FakeTimer timer in timers)
                timer.OnDetectionEvent += (system, frequency, time, peak) => typeof(TimingSystemManager).GetMethod("OnDetectionEvent", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance).Invoke(manager, new object[] { system, frequency, time, peak });
        }

        private static bool Within(double seconds, Func<bool> condition)
        {
            return SpinWait.SpinUntil(condition, TimeSpan.FromSeconds(seconds));
        }

        private static Race Ready(EventManager events, Pilot[] pilots)
        {
            Race race = events.RaceManager.AddRaceToRound(events.RoundManager.CreateEmptyRound(EventTypes.Race));
            events.RaceManager.SetRacePilots(race, pilots.Select((p, i) => Tuple.Create(p, events.Channels[i])).ToList(), false);
            events.RaceManager.SetRace(race);
            return race;
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void ARaceCutOffByAPowerCutIsCarriedOnOrEnded(bool carryOn)
        {
            TestEvent.Open(2, (events, pilots) =>
            {
                RaceManager races = events.RaceManager;
                FakeTimer timer = new FakeTimer { Connected = true };
                Use(races.TimingSystemManager, timer);
                Race race = Ready(events, pilots);
                Assert.True(races.PreRaceStart() && races.StartRaceInLessThan(TimeSpan.Zero, TimeSpan.Zero));
                Assert.Null(races.GetRaceToRecover());
                DateTime crossing = race.Start.AddSeconds(4);
                races.AddManualLap(pilots[0], crossing);

                races.TimingSystemManager.EndDetection(EndDetectionType.Abort);
                typeof(RaceManager).GetProperty(nameof(RaceManager.CurrentRace)).SetValue(races, null);
                races.Clear();
                races.LoadRaces(events.Event);

                Race found = races.GetRaceToRecover();
                Assert.Equal(race.ID, found.ID);
                races.SetRace(found);
                Assert.False(races.RaceRunning);
                Assert.False(races.CanRunRace);
                Assert.Same(found, races.GetRaceToResume());
                Assert.True(races.RaceFinished);
                // Going on to the next race passes it over.
                Assert.Null(races.GetNextRace(true));

                if (carryOn)
                {
                    int starts = timer.Starts;
                    Assert.True(races.ResumeRace(found));
                    Assert.Equal(starts + 1, timer.Starts);
                    Assert.True(races.RaceRunning);
                    Assert.Single(found.GetValidLaps(pilots[0], true));
                    Assert.True(races.EndRace());
                }
                else
                {
                    Assert.True(races.EndInterruptedRace(found));
                    Assert.Equal(crossing, found.End, TimeSpan.FromMilliseconds(2));
                    Assert.NotNull(events.ResultManager.GetResult(found, pilots[0]));
                    Assert.False(races.EndInterruptedRace(found));
                }
                Assert.Null(races.GetRaceToRecover());
                Assert.True(found.Ended);
            });
        }

        [Fact]
        public void StoppingDuringTheDelayMeansNoRace()
        {
            TestEvent.Open(2, (events, pilots) =>
            {
                FakeTimer timer = new FakeTimer { Connected = true };
                Use(events.RaceManager.TimingSystemManager, timer);
                Race race = Ready(events, pilots);
                RaceManager races = events.RaceManager;

                Assert.True(races.PreRaceStart());
                Task<bool> start = Task.Run(() => races.StartRaceInLessThan(TimeSpan.FromSeconds(20), TimeSpan.FromSeconds(20)));
                Assert.True(Within(5, () => timer.Starts == 1));
                races.AbortRaceStart();
                Assert.True(start.Wait(2000));
                Assert.True(races.CancelRaceStart(false));
                Assert.False(race.Started);
                Assert.Equal(1, timer.Stops);

                // Cancelled while they were being told to arm: the timer isn't started at all.
                Assert.True(races.PreRaceStart());
                races.CancelRaceStart(false);
                Assert.True(races.StartRaceInLessThan(TimeSpan.Zero, TimeSpan.Zero));
                Assert.Equal(1, timer.Starts);
                Assert.False(race.Started);

                // And the next start is a normal one, timed from when the slow timer was ready.
                timer.StartTakes = TimeSpan.FromSeconds(1.5);
                DateTime before = DateTime.Now;
                Assert.True(races.PreRaceStart() && races.StartRaceInLessThan(TimeSpan.Zero, TimeSpan.Zero));
                Assert.True(race.Running);
                Assert.True(race.Start - before >= timer.StartTakes);
                races.EndRace();
            });
        }

        [Fact]
        public void OnlyTheTimerThatCameBackIsStartedAgain()
        {
            TestEvent.Open(2, (events, pilots) =>
            {
                FakeTimer good = new FakeTimer { Connected = true }, flaky = new FakeTimer { Connected = true }, off = new FakeTimer { ConnectTakes = TimeSpan.FromSeconds(4) };
                TimingSystemManager manager = events.RaceManager.TimingSystemManager;
                Use(manager, good, flaky);
                Ready(events, pilots);
                Assert.True(events.RaceManager.PreRaceStart() && events.RaceManager.StartRaceInLessThan(TimeSpan.Zero, TimeSpan.Zero));
                List<int> frequencies = flaky.Frequencies;
                Assert.NotEmpty(frequencies);

                Use(manager, good, flaky, off);
                flaky.Frequencies = new List<int>();
                flaky.FailStarts = 1;
                flaky.Connected = false;
                manager.Connect();

                // Without waiting for the one that is off, and tried again after the first try failed.
                Assert.True(Within(3.8, () => flaky.Starts == 3));
                Assert.Equal(frequencies, flaky.Frequencies);
                Assert.Equal((1, 0), (good.Starts, good.Stops));
                events.RaceManager.EndRace();
            });
        }

        [Fact]
        public void EveryPrimaryTimerEndsLapsAndSoDoesALoneSplit()
        {
            TestEvent.Open(2, (events, pilots) =>
            {
                TimingSystemManager manager = events.RaceManager.TimingSystemManager;
                FakeTimer one = new FakeTimer { Connected = true }, two = new FakeTimer { Connected = true };
                List<(int, bool)> passes = new List<(int, bool)>();
                manager.DetectionEvent += (type, index, frequency, time, isLapEnd, peak) => passes.Add((index, isLapEnd));

                Use(manager, one, two);
                one.Pass(5658);
                two.Pass(5695);
                FakeTimer alone = new FakeTimer { Connected = true };
                alone.Settings.Role = TimingSystemRole.Split;
                Use(manager, alone);
                alone.Pass(5658);
                Assert.Equal(new[] { (0, true), (0, true), (0, true) }, passes);
            });
        }

        [Fact]
        public void AMarshalledLapGoesToItsOwnRace()
        {
            TestEvent.Open(2, (events, pilots) =>
            {
                Use(events.RaceManager.TimingSystemManager, new FakeTimer { Connected = true });
                Race flown = Ready(events, pilots);
                Assert.True(events.RaceManager.PreRaceStart() && events.RaceManager.StartRaceInLessThan(TimeSpan.Zero, TimeSpan.Zero));
                events.RaceManager.EndRace();
                Race next = Ready(events, pilots);

                events.RaceManager.AddManualLapWithRace(flown, pilots[0], flown.Start.AddSeconds(20), 0);
                Assert.Single(flown.GetValidLaps(pilots[0], true));
                Assert.Empty(next.Laps);
            });
        }
    }
}
