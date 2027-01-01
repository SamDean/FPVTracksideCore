using RaceLib;
using RaceLib.Format;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Tools;
using Xunit;

namespace UI.Tests
{
    // Flies whole brackets with random results.
    [Collection("Event selector server")]
    public class BracketTests
    {
        private static void Fly(EventManager events, Race race, Random random, int finishers = int.MaxValue)
        {
            int position = 1;
            foreach (Pilot pilot in race.Pilots.OrderBy(p => random.Next()).ToArray())
            {
                events.ResultManager.SetResult(race, pilot, Math.Min(position, finishers + 1), 0, position > finishers);
                position++;
            }
        }

        private static Round Next(EventManager events, Round round)
        {
            return events.RoundManager.GetStageRounds(round.Stage).Where(r => r.Order > round.Order).OrderBy(r => r.Order).FirstOrDefault(r => events.RaceManager.GetRaces(r).Any());
        }

        // Everyone but the back half of each losers' race is in the next round, once, on a channel of their own.
        private static void FlyToTheEnd(EventManager events, Round round, int seed, int finishers)
        {
            Random random = new Random(seed);
            for (int i = 0; i < 20; i++)
            {
                Race[] races = events.RaceManager.GetRaces(round);
                int out_ = races.Where(r => r.Bracket == Brackets.Losers).Sum(r => r.PilotCount / 2);
                Pilot[] before = races.SelectMany(r => r.Pilots).ToArray();
                Assert.Equal(before.Length, before.Distinct().Count());
                foreach (Race race in races)
                    Fly(events, race, random, finishers);

                Round next = Next(events, round);
                if (next == null)
                {
                    Assert.True(races.Length == 1, "ended with " + races.Length + " races, in round " + (i + 1));
                    return;
                }
                Race[] nextRaces = events.RaceManager.GetRaces(next);
                Pilot[] after = nextRaces.SelectMany(r => r.Pilots).ToArray();
                Assert.True(after.Length == before.Length - out_ && after.Distinct().Count() == after.Length && !after.Except(before).Any(),
                    "round " + (i + 2) + ": " + after.Length + " pilots of " + before.Length + " less " + out_);
                Assert.All(nextRaces, r => Assert.Equal(r.PilotCount, r.PilotChannelsSafe.Select(pc => pc.Channel).Distinct().Count()));
                round = next;
            }
            Assert.Fail("never ends");
        }

        [Theory]
        [InlineData(16, 4, 99)]
        [InlineData(10, 5, 99)]
        [InlineData(13, 4, 99)]
        [InlineData(7, 4, 99)]
        [InlineData(3, 4, 99)]
        [InlineData(16, 4, 1)]
        public void DoubleEliminationLosesNobodyAndEnds(int pilots, int channels, int finishers)
        {
            TestEvent.Open(pilots, (events, all) =>
            {
                for (int seed = 0; seed < 2; seed++)
                {
                    Round round = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                    events.RoundManager.GenerateStageRound(round, StageTypes.DoubleElimination, all);
                    Assert.Equal(pilots, events.RaceManager.GetRaces(round).Sum(r => r.PilotCount));
                    FlyToTheEnd(events, round, seed, finishers);
                }
            }, channels);
        }

        [Fact]
        public void TheDoubleEliminationScriptLosesNobody()
        {
            TestEvent.Open(16, (events, all) =>
            {
                DirectoryInfo scripts = Directory.CreateDirectory(Path.Combine(IOTools.WorkingDirectory.FullName, "scripts"));
                File.Copy(Path.Combine(AppContext.BaseDirectory, "scripts", "double_elimination.lua"), Path.Combine(scripts.FullName, "double_elimination.lua"));
                Random random = new Random(1);
                for (int i = 0; i < 4; i++)
                {
                    Round round = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                    events.RoundManager.GenerateStageRound(round, StageTypes.Default, all, stage => stage.ScriptFormatFilename = "double_elimination.lua");
                    Race[] races = events.RaceManager.GetRaces(round);
                    Assert.Equal(16, races.Sum(r => r.PilotCount));
                    foreach (Race race in races)
                        Fly(events, race, random);
                    Assert.Equal(all.OrderBy(p => p.Name), events.RaceManager.GetRaces(Next(events, round)).SelectMany(r => r.Pilots).OrderBy(p => p.Name));
                }
            });
        }

        [Fact]
        public void ARaceBeingFlownKeepsItsPilots()
        {
            TestEvent.Open(8, (events, all) =>
            {
                Round round = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                events.RoundManager.GenerateStageRound(round, StageTypes.DoubleElimination, all);
                Race[] first = events.RaceManager.GetRaces(round);
                foreach (Race race in first)
                    Fly(events, race, new Random(2));

                Race flying = events.RaceManager.GetRaces(Next(events, round)).First();
                flying.Start = DateTime.Now;
                string before = string.Join(",", flying.PilotChannelsSafe.Select(pc => pc.Pilot.Name + "@" + pc.Channel));
                Fly(events, first[0], new Random(5));
                Assert.Equal(before, string.Join(",", flying.PilotChannelsSafe.Select(pc => pc.Pilot.Name + "@" + pc.Channel)));
                Pilot[] seated = events.RaceManager.GetRaces(flying.Round).SelectMany(r => r.Pilots).ToArray();
                Assert.Equal(seated.Length, seated.Distinct().Count());
            });
        }

        [Fact]
        public void SheetBracketsRememberWhoIsWho()
        {
            string Places(Stage stage) => stage.SheetPilots;
            TestEvent.Open(8, (events, all) =>
            {
                SheetFormatManager sheets = events.RoundManager.SheetFormatManager;
                SheetFormatManager.SheetFile sheet = sheets.GetSheetFile("8UP_DOUBLE_ELIM.xlsx");
                Round round = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                events.RoundManager.GenerateStageRound(round, StageTypes.Default, all, stage =>
                {
                    stage.SheetFormatFilename = sheet.FileInfo.Name;
                    sheets.LoadSheet(stage, all, true, round);
                });
                Random random = new Random(3);
                foreach (Race race in events.RaceManager.GetRaces(round))
                    Fly(events, race, random);
                string places = Places(round.Stage);
                Assert.Equal(8, places.Split('\n').Length);
                string second = string.Join(" | ", events.RaceManager.GetRaces(Next(events, round)).Select(r => string.Join(",", r.Pilots.Select(p => p.Name))));

                // Someone joins, and the sheet is loaded again as when the event is reopened.
                events.AddPilot(Pilot.CreateFromName("Late"), events.Channels[0]);
                Assert.Equal(places, Places(round.Stage));
                sheets.LoadSheet(round.Stage, null, true);
                Assert.Equal(places, Places(round.Stage));
                Assert.Equal(second, string.Join(" | ", events.RaceManager.GetRaces(Next(events, round)).Select(r => string.Join(",", r.Pilots.Select(p => p.Name)))));
            }, sheet: "8UP_DOUBLE_ELIM.xlsx");
        }

        [Fact]
        public void DroppingTheWorstRoundIsFairToWhoMissedOne()
        {
            TestEvent.Open(4, (events, all) =>
            {
                Round first = events.RoundManager.CreateEmptyRound(EventTypes.Race);
                events.RoundManager.GenerateFillRound(first, new AutoFormat(events), new RoundPlan(events, null, null));
                events.RoundManager.AddSumPoints(first);
                first.Stage.PointSummary.DropWorstRound = true;
                Round last = first;
                for (int i = 0; i < 2; i++)
                    last = events.RoundManager.CloneRound(last, first.Stage).First().Round;

                Race[][] races = events.RoundManager.GetStageRounds(first.Stage).OrderBy(r => r.Order).Select(r => events.RaceManager.GetRaces(r)).ToArray();
                // The first pilot misses the first round, the second the middle one.
                using (IDatabase db = DatabaseFactory.Open(events.EventId))
                {
                    races[0][0].RemovePilot(db, all[0]);
                    races[1][0].RemovePilot(db, all[1]);
                }
                foreach (Race race in races.SelectMany(r => r))
                    foreach (Pilot pilot in race.Pilots)
                        events.ResultManager.SetResult(race, pilot, 1, 5, false);

                Assert.Equal(new[] { 10, 10, 10, 10 }, all.Select(p => events.ResultManager.GetPointsTotal(last, p)));
            });
        }
    }
}
