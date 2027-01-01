import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { GoogleOptions } from '../../types.ts';
import { startGoogleHost } from '../start-google-host.ts';
import type { SeededEvent } from './types.ts';

const listedEvent = z.looseObject({ eventID: z.string(), title: z.string() });
const listedEvents = z.object({ events: z.array(listedEvent), next: z.string().nullable() });
const doneSchema = z.object({ kind: z.literal('done'), value: z.unknown() });

// A host with one connected account, whose calendar a test fills. An event is on 2 March 2027 unless the
// test says when.
export async function startCalendarHost(changed: Partial<GoogleOptions> = {}) {
  const host = await startGoogleHost(changed);

  const address = 'robin@library.example';

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address },
    { leftOut: ['gmail', 'drive'] },
  );

  const calendar = host.google.calendar;

  const listEvents = async (input: object = {}) => {
    const listed = await host.act('google.calendar-list-events', {
      from: '2027-03-01T00:00:00+13:00',
      to: '2027-03-08T00:00:00+13:00',
      ...input,
    });

    invariant(listed.kind === 'done', `the events are listed: ${JSON.stringify(listed)}`);

    return listedEvents.parse(doneSchema.parse(listed).value);
  };

  return {
    ...host,
    address,
    accountID,
    calendar,
    listEvents,

    // Puts an event in the calendar and has nixie list it, and returns nixie's ID of it.
    showEvent: async (event: Partial<SeededEvent> = {}, calendarID?: string) => {
      const summary = event.summary ?? 'Prune the pears';

      calendar.seed(
        address,
        {
          id: 'pears',
          start: '2027-03-02T09:00:00+13:00',
          end: '2027-03-02T10:00:00+13:00',
          ...event,
          summary,
        },
        calendarID,
      );

      const where = calendarID === undefined ? {} : { calendarID };

      const listed = await listEvents(where);

      const found = listed.events.find((one) => one.title === summary);

      invariant(found !== undefined, `${summary} is listed`);

      return found.eventID;
    },

    // The writes that reached Google, each with its sendUpdates.
    listWrites: () =>
      host.google.requests
        .filter((request) => request.address.includes('/calendar/v3/') && request.method !== 'GET')
        .map((request) => `${request.method} ${request.query.get('sendUpdates') ?? 'unsaid'}`),

    // Google does what the first request of a method asks, and its answer never comes.
    loseAnswerTo: (method: string, when: 'after' | 'before' = 'after') => {
      const lost = { count: 0 };

      host.google.hooks.isSilent = (request, at) => {
        const isLost = request.method === method && at === when && lost.count === 0;

        lost.count += isLost ? 1 : 0;

        return isLost;
      };
    },
  };
}
