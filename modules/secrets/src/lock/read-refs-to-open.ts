import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { AskedAct, LockOptions } from './types.ts';

const revealed = z.object({ ref: z.string() });

// The secrets that an act may open, as the distribution says for its operation and input.
export function readRefsToOpen(
  tx: Pick<ReadTx<ServiceScope>, 'wired'>,
  options: Pick<LockOptions, 'opens'>,
  act: AskedAct,
): Promise<readonly string[]> {
  if (act.operation === 'secrets.reveal') {
    const input = revealed.safeParse(act.input);
    const refs = input.success ? [input.data.ref] : [];

    return Promise.resolve(refs);
  }

  const opens = options.opens ?? {};
  const read = Object.hasOwn(opens, act.operation) ? opens[act.operation] : undefined;

  return read === undefined ? Promise.resolve([]) : read(tx.wired, act.input);
}
