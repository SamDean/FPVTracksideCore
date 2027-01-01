using RaceLib;
using RaceLib.Format;
using System;
using System.Linq;
using Xunit;

namespace UI.Tests
{
    [Collection("Event selector server")]
    public class RoundsTests
    {
        private static void Finish(EventManager events, Round round)
        {
            foreach (Race race in events.RaceManager.GetRaces(round))
            {
                int position = 1;
                foreach (Pilot pilot in race.Pilots.OrderBy(p => p.Name).ToArray())
                {
                    events.ResultManager.SetResult(race, pilot, position, events.ResultManager.GetPoints(position), false);
                    position++;
                }
            }
        }

        private static void AllSeated(Race[] races, int pilots)
        {
            Assert.Equal(pilots, races.Sum(r => r.PilotCount));
            Assert.All(races.SelectMany(r => r.PilotChannelsSafe), pc => Assert.NotEqual(Channel.None, pc.Channel));
        }

        [Theory]
        [InlineData(PilotOrdering.Ordered)]
        [InlineData(PilotOrdering.Seeded)]
        public void PilotsWhoMissedTheRoundBeforeGetAChannel(PilotOrdering ordering)
        {
            TestEvent.Open(8, (events, pilots) =>
            {
                Round first = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                Race[] races = events.RoundManager.GenerateRound(new RoundPlan(events, first, null, pilots) { PilotSeeding = ordering, NumberOfRaces = 2 }).ToArray();
                Assert.Equal(2, races.Length);
                AllSeated(races, 8);
            });
        }

        [Fact]
        public void ChaseTheAceGoesOnUntilSomeoneHasWonTwice()
        {
            TestEvent.Open(6, (events, pilots) =>
            {
                Round round = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                events.RoundManager.GenerateStageRound(round, StageTypes.ChaseTheAce, pilots);
                Assert.Equal(pilots.Take(4), Assert.Single(events.RaceManager.GetRaces(round)).Pilots.OrderBy(p => p.Name));

                Round[] InStage() => events.RoundManager.GetStageRounds(round.Stage).ToArray();

                Assert.Single(InStage());
                Finish(events, round);
                // The round after it is made by itself, and only once.
                Assert.Equal(2, InStage().Length);
                Assert.False(events.RoundManager.ContinueStage(round));

                Finish(events, InStage().Single(r => r != round));
                Assert.Equal(2, InStage().Length);
            });
        }

        [Fact]
        public void TotalsAddUpTheRoundsAndShareEqualPositions()
        {
            TestEvent.Open(4, (events, pilots) =>
            {
                Round first = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                events.RoundManager.GenerateRound(new RoundPlan(events, first, null, pilots) { PilotSeeding = PilotOrdering.Ordered, NumberOfRaces = 2 });
                Round flown = events.RaceManager.Races.First().Round;
                Finish(events, flown);
                Race[] again = events.RoundManager.CloneRound(flown, flown.Stage).ToArray();
                Finish(events, again[0].Round);

                var totals = RoundTotals.Calculate(events, again[0].Round, TotalBy.Points);
                int win = events.ResultManager.GetPoints(1), second = events.ResultManager.GetPoints(2);
                Assert.Equal(new[] { 1, 1, 3, 3 }, totals.Select(t => t.Position));
                Assert.Equal(new[] { 2 * win, 2 * win, 2 * second, 2 * second }, totals.Select(t => t.Total));
                Assert.Equal(new[] { win, win }, totals[0].PerRound.Values);
                Assert.All(RoundTotals.Calculate(events, again[0].Round, TotalBy.PackCount), t => Assert.Equal((2, 1), (t.Total, t.Position)));
            });
        }
    }
}
