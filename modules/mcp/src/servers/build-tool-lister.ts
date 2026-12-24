import type { Clock, Worker } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { Keys, MCPScope } from '../types.ts';
import { listTools } from '../wire/list-tools.ts';
import type { ServerList } from './create-server-list.ts';

const EVERY_MS = 60 * 60_000;

// Flat, because a server that never answers must not hold up one that was connected since.
const BACK_OFF_MS = 60_000;

// Lists the tools of each server once, after it is connected. The user's own action stands in for
// their answer when the rules would ask about the place.
export function buildToolLister(
  list: ServerList,
  keys: Pick<Keys, 'seal'>,
  clock: Clock,
): Worker<MCPScope> {
  const collectUnlisted = () => list.list().filter((server) => server.tools === null);

  return {
    name: 'list-tools',
    everyMs: EVERY_MS,
    backOffMs: BACK_OFF_MS,
    wakesOn: { kinds: [MCP_KINDS.connected] },
    reaches: () =>
      collectUnlisted().map((server) => ({
        origin: server.address.origin,
        coveredBy: server.connectedBy,
      })),
    work: async (context) => {
      const failures: Error[] = [];

      for (const server of collectUnlisted()) {
        if (context.closing.aborted) {
          return;
        }

        try {
          const line = {
            url: server.address.url,
            network: context.network,
            key: keys.seal(server.keyRef),
          };

          const tools = await withLimit(clock, context.signal, (signal) => listTools(line, signal));

          await context.write((tx) =>
            tx.append({
              kind: MCP_KINDS.listed,
              subject: { type: SERVER_SUBJECT_TYPE, id: server.connectionID },
              payload: { tools: [...tools] },
            }),
          );
        } catch (error) {
          const failure =
            error instanceof Error ? error : new Error('a listing failed', { cause: error });

          failures.push(failure);
        }
      }

      const [first] = failures;

      if (first !== undefined) {
        throw first;
      }
    },
  };
}

// How long one server may take over all the pages of its listing.
const LISTING_LIMIT_MS = 10_000;

// Aborts the work once its time is over, and stops the wait when the work ends first.
async function withLimit<T>(
  clock: Clock,
  ended: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const done = new AbortController();
  const late = new AbortController();

  const abortLate = async () => {
    await clock.sleep(LISTING_LIMIT_MS, AbortSignal.any([ended, done.signal]));

    late.abort(new Error('the server took more than 10 seconds to list its tools'));
  };

  const waiting = toSettledResult(abortLate());

  try {
    return await work(AbortSignal.any([ended, late.signal]));
  } finally {
    done.abort();

    await waiting;
  }
}
