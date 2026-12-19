import type { Listing } from '@heynixie/kernel';
import type { Answered, Replay, Script } from '@heynixie/replay';
import { buildPlaceholder } from './build-placeholder.ts';

// A loop that pages until an answer says stop never hears one, so the dry run gives up in time.
const ROUNDS = 30;
const ACTIONS = 200;

// Runs the script with a placeholder for each answer. Nothing acts, and nothing is kept. Returns the
// operations it asked for.
export async function runDry(
  replay: Replay,
  script: Script,
  listings: readonly Pick<Listing, 'operation' | 'output'>[],
): Promise<readonly string[]> {
  const outputs = new Map(listings.map((listing) => [listing.operation, listing.output]));

  const history: Answered[] = [];

  const operations = new Set<string>();

  for (let round = 0; round < ROUNDS; round += 1) {
    const next = await replay(script, history);

    if (next.kind !== 'wants' || next.wants.length === 0 || history.length > ACTIONS) {
      break;
    }

    for (const want of next.wants) {
      operations.add(want.operation);

      history.push({
        ...want,
        answer: { ok: true, value: buildPlaceholder(outputs.get(want.operation)) },
      });
    }
  }

  return [...operations];
}
