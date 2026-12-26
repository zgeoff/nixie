import type { OutputOf } from '@heynixie/contract';

type Session = Pick<OutputOf<'devices.list'>[number], 'sessionID' | 'deviceName'>;

// Enough of a random ID to tell two browsers apart, and to find one in what nixie sessions prints.
const SHOWN_ID_LENGTH = 8;

// The name that the page shows for each session, by its ID. Two with one name also show the start of
// their session ID, and one with no readable name shows that alone.
export function buildSessionNames(sessions: readonly Session[]): ReadonlyMap<string, string> {
  const named = sessions.map((session) => ({
    sessionID: session.sessionID,
    name: (session.deviceName ?? '').trim().replaceAll(/\s+/gu, ' '),
    shownID: session.sessionID.slice(0, SHOWN_ID_LENGTH),
  }));

  return new Map(
    named.map((session) => {
      const isShared = named.some(
        (other) => other.sessionID !== session.sessionID && other.name === session.name,
      );

      if (session.name === '') {
        return [session.sessionID, session.shownID];
      }

      const shown = isShared ? `${session.name} (${session.shownID})` : session.name;

      return [session.sessionID, shown];
    }),
  );
}
