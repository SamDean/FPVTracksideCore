// The one place that talks to FPVTrackside's REST API (documentation/REST_API.md).

const TOKEN_KEY = 'fpv-token'
// The app answers within 15 s or says it is busy.
const TIMEOUT_MS = 17000

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

let token = sessionStorage.getItem(TOKEN_KEY)

export function setToken(value: string | null): void {
  token = value
  if (value) sessionStorage.setItem(TOKEN_KEY, value)
  else sessionStorage.removeItem(TOKEN_KEY)
}

async function send(method: string, url: string, body?: unknown, onHeaders?: (headers: Headers) => void, timeoutMs = TIMEOUT_MS): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }
  catch (error) {
    throw new ApiError(0, 'offline', `FPVTrackside isn't answering (${error instanceof Error ? error.message : String(error)})`)
  }
  onHeaders?.(response.headers)
  const text = await response.text()
  let data: unknown
  try {
    data = text ? JSON.parse(text) : null
  }
  catch {
    // The dev proxy answers in plain text when FPVTrackside is closed.
    throw new ApiError(response.status, 'offline', 'FPVTrackside isn\'t answering')
  }
  if (!response.ok) {
    const { code, error } = (data ?? {}) as { code?: string, error?: string }
    throw new ApiError(response.status, code ?? 'offline', error ?? 'FPVTrackside isn\'t answering')
  }
  return data
}

export const api = {
  get: async <T>(path: string, onHeaders?: (headers: Headers) => void, timeoutMs?: number): Promise<T> => await send('GET', `/api/v1/${path}`, undefined, onHeaders, timeoutMs) as T,
  write: async <T>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body: unknown = {}, timeoutMs?: number): Promise<T> => await send(method, `/api/v1/${path}`, body, undefined, timeoutMs) as T,
  /** The event file the results page reads. The only place the app publishes its channel colours. */
  channelColors: async (eventId: string): Promise<string[] | null> => {
    const file = await send('GET', `/events/${eventId}/Event.json`) as { ChannelColors: string[] | null }[]
    return file[0]?.ChannelColors ?? null
  },
}
