// The parts of documentation/REST_API.md this app reads.

export type Role = 'none' | 'seeder' | 'operator' | 'admin'
export type RaceState = 'pending' | 'running' | 'finished'
export type ControlState = 'none' | 'ready' | 'starting' | 'running' | 'finished'

export interface ApiInfo {
  version: string
  eventId: string | null
  eventName: string | null
  role: Role
  signedInAs: string
  signedInVia: 'this-computer' | 'session' | 'key' | 'environment-token' | 'anonymous'
  raceControlEnabled: boolean
}

export interface Channel {
  id: string
  label: string
  band: string
  number: number
  frequency: number
}

export interface EventInfo {
  id: string
  name: string
  eventType: string
  laps: number
  pbLaps: number
  raceLengthSeconds: number
  start: string
  channels: Channel[]
  pilotCount: number
}

/** A picture, or a silent clip when `video` is set. The address changes when the file does. */
export interface PilotPhoto { url: string, video: boolean, flipped: boolean, mirrored: boolean }

export interface Pilot {
  id: string
  name: string
  /** How speech says the name. */
  phonetic: string | null
  firstName: string | null
  lastName: string | null
  aircraft: string | null
  catchPhrase: string | null
  discordId: string | null
  velocidroneUid: string | null
  practicePilot: boolean
  photo: PilotPhoto | null
  channel: Channel | null
}

export interface Round {
  id: string
  number: number
  name: string | null
  eventType: string
  order: number
  stage: string | null
  /** Its stage is a bracket or other format, which makes its next rounds. */
  makesRounds?: boolean
  raceCount: number
}

/** A round that was just made, and who found no free channel in it. */
export interface RoundMade extends Round { leftOut: string[] }

export interface RoundFormat { key: string, name: string, description: string | null, /** The most it takes. Null for any number. */ pilots: number | null }

/** A place in the qualifying order, by the best laps in a row. */
export interface Seed { seed: number, pilotId: string, name: string, bestSeconds: number | null, races: number }

export type TotalBy = 'Points' | 'BestLaps' | 'EventLaps' | 'RaceTime' | 'LapCount' | 'PackCount'

export interface RoundTotals {
  by: TotalBy
  stage: string | null
  /** How many laps in a row are timed, when it is about those. */
  laps: number | null
  rounds: Round[]
  pilots: { position: number, pilotId: string, name: string, bracket: string | null, total: number, timeSeconds: number | null, perRound: (number | null)[] }[]
}

export interface Seat {
  pilotId: string
  name: string
  channel: Channel
}

export interface RaceSummary {
  id: string
  roundId: string
  roundNumber: number
  raceNumber: number
  name: string
  eventType: string
  state: RaceState
  isCurrent: boolean
  start: string | null
  end: string | null
  targetLaps: number
  bracket: string
  pilots: Seat[]
}

export interface Lap {
  id: string
  detectionId: string
  pilotId: string
  /** 0 is the holeshot. */
  number: number
  valid: boolean
  lengthSeconds: number
  raceTimeSeconds: number
}

export interface Detection {
  id: string
  pilotId: string
  raceTimeMs: number
  isLapEnd: boolean
  /** 0 is the lap line, higher numbers are split gates. */
  timingSystemIndex: number
  lapNumber: number
  valid: boolean
}

export interface Result {
  pilotId: string
  name: string
  position: number
  points: number
  lapsFinished: number
  timeSeconds: number
  dnf: boolean
}

export interface Race extends RaceSummary {
  laps: Lap[]
  results: Result[]
}

/** The whole event in one read, without the crossings. */
export interface Meeting {
  event: EventInfo
  pilots: Pilot[]
  rounds: Round[]
  races: Race[]
}

export interface TrainingStanding {
  pilotId: string
  name: string
  /** Adjusted time is real time divided by this. */
  scale: number
  /** A longer gap than this between laps counts as another pack. */
  packTimeSeconds: number
  laps: number
  packs: number
  /** Null with nothing to rank by. */
  position: number | null
  bestSeconds: number | null
  adjustedSeconds: number | null
  /** The fastest laps in a row, and that adjusted. Only when ranked by them. */
  runSeconds: number | null
  adjustedRunSeconds: number | null
  gapUpSeconds: number | null
  gapDownSeconds: number | null
  /** In place of the seconds when ranked by laps or packs. */
  gapUpCount: number | null
  gapDownCount: number | null
}

export type RankBy = 'BestLap' | 'BestLaps' | 'MostLaps' | 'MostPacks'

/** One training day, best first. The date is null when nobody has trained. */
export interface Training {
  active: boolean
  state: 'closed' | 'waiting' | 'timing' | 'paused'
  /** Why it is waiting. */
  problem: string | null
  /** Anyone may add themselves, enter their details and picture, and take a free channel, without signing in. */
  selfRegister: boolean
  rankBy: RankBy
  /** How many laps in a row BestLaps counts. */
  rankLaps: number
  /** Who is flying now. */
  channels: { channelId: string, pilotId: string }[]
  date: string | null
  pilots: TrainingStanding[]
}

export interface RaceControl {
  state: ControlState
  canStart: boolean
  raceControlEnabled: boolean
  elapsedSeconds: number
  /** How long the current race has been stopped in all, once it was resumed. */
  pausedSeconds: number
  /** False during a race means that laps are being lost. */
  timerConnected: boolean
  /** Pilots who are out of the current race. */
  crashedOut: string[]
  /** Why the last start came to nothing after the countdown had begun. */
  startProblem: string | null
  /** A race FPVTrackside was closed in. Nothing times it until it is resumed. When it is selected, the state is finished and it has no end. */
  interrupted: RaceSummary | null
  currentRace: RaceSummary | null
  nextRace: RaceSummary | null
}

/** GET timer?signal=true. `strength` is 0 to 1 of what the timer can show. */
export interface TimerSignals {
  connected: boolean
  signal: { frequency: number, channel: string | null, strength: number, passing: boolean }[] | null
}

export interface ChannelVideo {
  channelId: string
  /** Shared by channels on the same camera. Null until the camera streams. */
  path: string | null
  x: number
  y: number
  width: number
  height: number
  mirrored: boolean
}

export interface LiveVideo {
  /** 0 while the video server starts. */
  port: number
  channels: ChannelVideo[]
  /** Only when asked for, and only for an admin. */
  cameras?: CameraState[] | null
}

/** `key` is the camera's place in the cameras settings list. */
export interface CameraState {
  key: number
  name: string
  path: string | null
  connected: boolean
  recording: boolean
  width: number
  height: number
  frameRate: number
  /** The picture arrives the right way up, but still has to be mirrored. */
  mirrored: boolean
}
