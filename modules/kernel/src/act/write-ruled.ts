import type { KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, Check, Destination, JudgedImpact, Ruling } from '../types.ts';
import { ACTION_RULED } from './constants.ts';

export interface RuledEntry {
  readonly actionID: ActionID;
  readonly position: number;
  readonly check: Check['kind'];
  readonly phase: 'before-prepare' | 'commit';
  readonly ruling: Ruling;

  // The places the ruling covered, which an action that forgot its input can't work out again.
  readonly contacts: JudgedImpact['contacts'];

  // An allow for the user's routine read, which clients ignore. Any other ruling still shows.
  readonly routine: boolean;

  // The place an attempt found, such as a redirect, ruled on in place of the impact's.
  readonly destination?: Destination;
}

// Keeps every ruling an action got, in order, with the reason, and any place it covered, in the
// payload, so a forget of the action erases them.
export async function writeRuled(ktx: KernelWriteTx, entry: RuledEntry): Promise<void> {
  await ktx.append({
    kind: ACTION_RULED,
    subject: { type: 'kernel.action', id: entry.actionID },
    clear: {
      position: entry.position,
      check: entry.check,
      phase: entry.phase,
      ruling: entry.ruling.kind,
      ...(entry.routine && entry.ruling.kind === 'allow' ? { routine: true } : {}),
    },
    payload: {
      text: entry.ruling.reason.text,
      credits: entry.ruling.reason.credits.map((credit) => ({
        item: { type: credit.item.type, id: credit.item.id },
        version: credit.version,
      })),
      contacts:
        entry.contacts === 'any'
          ? 'any'
          : entry.contacts.map((contact) => ({ origin: contact.origin, within: contact.within })),
      ...(entry.destination === undefined
        ? {}
        : { destination: { kind: entry.destination.kind, id: entry.destination.id } }),
    },
  });
}
