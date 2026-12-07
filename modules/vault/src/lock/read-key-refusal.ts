import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext, VaultRowReader } from '../types';
import type { EntryKeyOpening, KeyAnswer } from './open-entry-key';
import { openEntryKey } from './open-entry-key';
import type { EntryState } from './pick-entry-state';
import { pickEntryState } from './pick-entry-state';

export type KeyRefusal = Exclude<EntryKeyOpening['kind'], 'opened'>;

// a state of the entry in which a call does nothing, such as not locked for an unlock
export type RefusedState = Exclude<EntryState, 'locked'>;

export interface OpeningRequest<Refused extends RefusedState> {
  readonly account: string;

  // what the call brings to open the entry's key, once its assertion passed
  readonly answer: KeyAnswer | undefined;

  // the states of the entry in which the call does nothing
  readonly refusedStates: readonly Refused[];
}

export type OpeningRefusal<Refused extends RefusedState> =
  | { readonly kind: 'key'; readonly refusal: KeyRefusal }
  | { readonly kind: 'entry'; readonly state: Refused };

// Why a call that opens a locked entry's key goes no further: the entry is in a state the call
// refuses, or what the call brings does not open its key. Null when the call goes ahead. A call
// runs it in the transaction of its passkey check, so a refusal commits nothing of that check.
export async function readKeyRefusal<Refused extends RefusedState>(
  context: VaultContext,
  reader: VaultRowReader,
  request: OpeningRequest<Refused>,
): Promise<OpeningRefusal<Refused> | null> {
  const entry = await readEntryByAccount(reader, request.account);

  const state = pickEntryState(entry);
  const refused = request.refusedStates.find((candidate) => candidate === state);

  if (refused !== undefined) {
    return { kind: 'entry', state: refused };
  }

  if (entry === undefined || state !== 'locked') {
    return null;
  }

  const opening = await openEntryKey(context, entry, request.answer, reader);

  return opening.kind === 'opened' ? null : { kind: 'key', refusal: opening.kind };
}
