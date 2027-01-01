import type { Resource } from './use-resource'
import { api } from '~/lib/api'

export interface EventListItem { id: string, name: string, start: string, open: boolean }
export interface NewEvent { name: string, eventType: string, laps?: number, raceLengthSeconds?: number }

export const eventDate = ({ start }: EventListItem): string => new Date(start).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

/** Every event FPVTrackside has, newest first. */
export function useEvents(): Resource<EventListItem[]> & { open: (event: EventListItem) => Promise<void>, create: (event: NewEvent) => Promise<EventListItem> } {
  const { goAway } = useFeed()
  const list = useResource<EventListItem[]>('app/events', 10000)
  return {
    ...list,
    open: event => goAway(`Opening ${event.name}`, () => api.write('POST', `app/events/${event.id}/open`), info => info.eventId === event.id),
    create: event => api.write<EventListItem>('POST', 'app/events', event),
  }
}
