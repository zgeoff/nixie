import type { OutputOf } from '@heynixie/contract';

type Session = Pick<OutputOf<'devices.list'>[number], 'sessionID' | 'issuedOn' | 'createdAtMs'>;

export interface EndedSessions<Listed> {
  // Each one that was signed in from it, from one of those, and so on.
  readonly ends: readonly Listed[];

  // Each one whose maker is gone from the list, which may have been signed in from it.
  readonly mayEnd: readonly Listed[];
}

// What signing one session out ends beside it, as far as the list can tell.
export function collectEndedSessions<Listed extends Session>(
  sessions: readonly Listed[],
  sessionID: string,
): EndedSessions<Listed> {
  const listedIDs = new Set(sessions.map((session) => session.sessionID));

  const signedOut = sessions.find((session) => session.sessionID === sessionID);
  const ends = collectDescendants(sessions, new Set([sessionID]));

  const endedIDs = new Set([sessionID, ...ends.map((session) => session.sessionID)]);

  const orphans = sessions.filter(
    (session) =>
      session.issuedOn !== null &&
      !listedIDs.has(session.issuedOn) &&
      !endedIDs.has(session.sessionID) &&
      signedOut !== undefined &&
      session.createdAtMs >= signedOut.createdAtMs,
  );

  const orphanIDs = new Set(orphans.map((session) => session.sessionID));

  const underOrphans = collectDescendants(sessions, orphanIDs);

  return { ends, mayEnd: [...orphans, ...underOrphans] };
}

function collectDescendants<Listed extends Session>(
  sessions: readonly Listed[],
  makerIDs: ReadonlySet<string>,
): readonly Listed[] {
  const children = sessions.filter(
    (session) => session.issuedOn !== null && makerIDs.has(session.issuedOn),
  );

  return children.length === 0
    ? []
    : [
        ...children,
        ...collectDescendants(sessions, new Set(children.map((session) => session.sessionID))),
      ];
}
