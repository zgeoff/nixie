import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelWriteTx } from '../kernel-parts.ts';
import { toStoredContacts } from '../places/to-stored-contacts.ts';
import type { ActionCheck, ActionID, Destination, JudgedImpact, Ruling } from '../types.ts';
import { ACTION_RULED } from './constants.ts';
import { toStoredCredits } from './to-stored-credits.ts';

export interface RuledEntry {
  readonly actionID: ActionID;
  readonly position: number;
  readonly check: ActionCheck['kind'];
  readonly phase: 'before-prepare' | 'commit';
  readonly ruling: Ruling;

  // The places the ruling covered, which an action that forgot its input can't work out again.
  readonly contacts: JudgedImpact['contacts'];

  // The subjects the contacts were read from, so a forget of one erases them here too.
  readonly copies: readonly SubjectRef[];

  // An allow for the user's routine read, which clients ignore. Any other ruling still shows.
  readonly routine: boolean;

  // The place an attempt found, such as a redirect, ruled on in place of the impact's.
  readonly destination?: Destination;
}

// Keeps every ruling an action got, in order, with the reason, and any place it covered, in the
// payload, so a forget of the action erases them. The credits stay in clear too, as IDs alone, so each
// item keeps when it last decided.
export async function writeRuled(ktx: KernelWriteTx, entry: RuledEntry): Promise<void> {
  const credits = toStoredCredits(entry.ruling.reason.credits);

  await ktx.append({
    kind: ACTION_RULED,
    subject: { type: 'kernel.action', id: entry.actionID },
    references: entry.copies.map((target) => ({ role: 'copies', target })),
    clear: {
      position: entry.position,
      check: entry.check,
      phase: entry.phase,
      ruling: entry.ruling.kind,
      ...(entry.routine && entry.ruling.kind === 'allow' ? { routine: true } : {}),
      ...(credits.length === 0 ? {} : { credits }),
    },
    payload: {
      text: entry.ruling.reason.text,
      credits,
      contacts: toStoredContacts(entry.contacts),
      ...(entry.destination === undefined
        ? {}
        : { destination: { kind: entry.destination.kind, id: entry.destination.id } }),
    },
  });
}
