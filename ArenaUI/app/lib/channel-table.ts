import type { Channel } from './api-types.ts'

// Every video channel FPVTrackside knows (RaceLib/Channel.cs). The API only lists an event's own.

/** FPVTrackside numbers its channels and uses the number as an ID. */
const idFor = (n: number): string => `${n.toString(16).padStart(8, '0')}-0000-0000-0000-000000000000`
const spaced = (first: number, step: number): number[] => Array.from({ length: 8 }, (_, i) => first + i * step)
const RACEBAND = spaced(5658, 37)

const band = (name: string, letter: string, firstId: number, frequencies: number[], numbers?: number[]): { name: string, channels: Channel[] } => ({
  name,
  channels: frequencies.map((frequency, i) => {
    const number = numbers?.[i] ?? i + 1
    return { id: idFor(firstId + i), label: `${letter}${number}`, band: name, number, frequency }
  }),
})

export const BANDS: { name: string, channels: Channel[] }[] = [
  band('Raceband', 'R', 9, RACEBAND),
  band('Fatshark', 'F', 1, spaced(5740, 20)),
  band('Band A', 'A', 17, spaced(5865, -20)),
  band('Band B', 'B', 25, spaced(5733, 19)),
  band('Band E', 'E', 41, [5705, 5685, 5665, 5645, 5885, 5905, 5925, 5945]),
  band('HDZero', 'R', 49, RACEBAND),
  band('HDZero, Fatshark channels', 'F', 57, [5760, 5800], [2, 4]),
  band('HDZero low band', 'L', 82, spaced(5362, 37)),
  band('DJI', 'D', 33, [5660, 5695, 5735, 5770, 5805, 5878, 5914, 5839]),
  band('DJI O3', 'O', 75, [5669, 5705, 5768, 5804, 5839, 5876, 5912]),
  band('DJI O4', 'R', 100, RACEBAND),
  band('Walksnail', 'R', 110, RACEBAND),
  band('Low band', 'L', 59, spaced(5333, 40)),
  band('Diatone', 'L', 67, spaced(5362, 37)),
]

const all = new Map(BANDS.flatMap(({ channels }) => channels.map(channel => [channel.id, channel])))
/** Ours when we know it, because several bands share labels such as R1. */
export const channelFor = (channel: Channel): Channel => all.get(channel.id.toLowerCase()) ?? channel
