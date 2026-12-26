import { z } from 'zod';
import { readRevealRefusal } from '../card/read-reveal-refusal.ts';
import { readEntry } from '../state/read-entry.ts';
import type { AskedAct, LockOptions, LocksReadTx } from './types.ts';

const revealed = z.object({ ref: z.string() });
const named = z.object({ entryID: z.string() });
const replaced = z.object({ entryID: z.string(), password: z.string() });

// The vault's own acts that open what an entry holds. An edit opens it only to replace the password.
const OPENS_ENTRY: ReadonlyMap<string, typeof named | typeof replaced> = new Map([
  ['vault.unlock', named],
  ['vault.sign-in', named],
  ['vault.change-password', named],
  ['vault.edit', replaced],
]);

// The secrets that an act may open: the vault's own acts from the entry they name, and any other as
// the distribution says for its operation and input.
export async function readRefsToOpen(
  tx: Pick<LocksReadTx, 'db' | 'wired'>,
  options: Pick<LockOptions, 'opens' | 'takesCards'>,
  act: AskedAct,
): Promise<readonly string[]> {
  if (act.operation === 'secrets.reveal') {
    const input = revealed.safeParse(act.input);

    if (!input.success || (await readRevealRefusal(tx, options, input.data.ref)) !== null) {
      return [];
    }

    return [input.data.ref];
  }

  const own = OPENS_ENTRY.get(act.operation);

  if (own !== undefined) {
    const input = own.safeParse(act.input);
    const entry = input.success ? await readEntry(tx, input.data.entryID) : null;

    // the password that a change makes is under the lock of the one it replaces
    return entry === null
      ? []
      : [...entry.refs, ...(entry.nextRef === null ? [] : [entry.nextRef])];
  }

  const opens = options.opens ?? {};
  const read = Object.hasOwn(opens, act.operation) ? opens[act.operation] : undefined;

  return read === undefined ? [] : read(tx.wired, act.input);
}
