import type { ReadTx } from '@heynixie/kernel';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import type { MomentParts, MomentScope } from '../types.ts';

export interface ShownTitle {
  // The moment as a card's sentence names it.
  readonly name: string;

  // Changes with the moment, so an answer to a card drawn before the change is stale.
  readonly basis: string;
}

export async function readShownTitle(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items' | 'options'>,
  momentID: string,
): Promise<ShownTitle> {
  // only the user reads a card, so it reaches every moment
  const asker = { agents: parts.options.agents, reach: { kind: 'every' } } as const;

  const read = await readChangeableMoment(tx, parts, { momentID, asker });

  return read.kind === 'found'
    ? {
        name: `the moment “${read.moment.body.title}”`,
        basis: `${read.moment.state} at version ${String(read.moment.version)}`,
      }
    : { name: 'a moment that is gone or can’t be read', basis: 'gone' };
}
