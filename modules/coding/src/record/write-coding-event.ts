import type { WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { SESSION_SUBJECT_TYPE } from '../constants.ts';
import type { CodingScope } from '../types.ts';
import type { CODING_CLEARS } from './coding-clears.ts';

type CodingKind = keyof typeof CODING_CLEARS;

interface SessionEvent<Kind extends CodingKind> {
  readonly kind: Kind;
  readonly sessionID: string;
  readonly clear: z.input<(typeof CODING_CLEARS)[Kind]>;

  // Words of the session's own, or of whoever started or joined it.
  readonly payload?: Readonly<Record<string, string | null | Readonly<Record<string, string>>>>;
}

// Appends one event of a session, and returns its ID.
export async function writeCodingEvent<Kind extends CodingKind>(
  tx: Pick<WriteTx<CodingScope>, 'append'>,
  event: SessionEvent<Kind>,
): Promise<string> {
  const appended = await tx.append({
    kind: event.kind,
    subject: { type: SESSION_SUBJECT_TYPE, id: event.sessionID },
    clear: { ...event.clear },
    copies: [],
    ...(event.payload === undefined ? {} : { payload: { ...event.payload } }),
  });

  return appended.eventID;
}
