import { serviceUseMark } from '@heynixie/kernel';
import type { Service } from '@heynixie/kernel';
import type { Guest } from '@heynixie/sandbox';
import type { GuestUse, Harness, ModelProvider } from '../../types.ts';

export interface FakeGuests {
  readonly guest: GuestUse;

  // Install it beside the agent, as a distribution installs the service that runs its sandboxes.
  readonly service: Service;

  // Each open, close and give-up, in order. A sandbox that a key gets anew has the next number.
  readonly log: string[];

  // Runs as a sandbox opens, so a test can fail the open or never answer it.
  opening: (signal: AbortSignal | undefined) => Promise<void>;

  // Runs as a sandbox closes.
  closing: () => Promise<void>;
}

const SERVICE_KEY = 'guests';

// Sandboxes in memory, one for each key until it is given up. They outlive the host that a test
// restarts, and run nothing.
export function createFakeGuests(): FakeGuests {
  const held = new Map<string, number>();

  const log: string[] = [];
  const made = { count: 0 };

  const fake: FakeGuests = {
    log,
    opening: () => Promise.resolve(),
    closing: () => Promise.resolve(),

    // Both are built for each host that reads them, as a new process would.
    get service() {
      return { key: SERVICE_KEY, start: () => ({}) };
    },
    get guest(): GuestUse {
      return {
        service: SERVICE_KEY,
        [serviceUseMark]: { bind: () => () => {} },
        open: async (key, options) => {
          await fake.opening(options?.signal);

          if (!held.has(key)) {
            made.count += 1;

            held.set(key, made.count);
          }

          const name = `${key} ${String(held.get(key))}`;

          log.push(`open ${name}`);

          return {
            ...buildIdleGuest(),
            sandboxID: name,
            close: async () => {
              log.push(`close ${name}`);

              await fake.closing();
            },
          };
        },
        remove: (_wired, key) => {
          if (held.delete(key)) {
            log.push(`remove ${key}`);
          }

          return Promise.resolve();
        },
      };
    },
  };

  return fake;
}

// A harness that opens the sandbox of each request, then answers from the provider.
export function buildGuestHarness(provider: ModelProvider): Harness<unknown> {
  return (_profile, _send, openGuest) => ({
    stream: async function* stream(request, signal) {
      try {
        await openGuest(request.cacheKey, signal);
      } catch (error) {
        yield { kind: 'failed', error: 'sandbox', detail: String(error) };

        return;
      }

      yield* provider.stream(request, signal);
    },
  });
}

function buildIdleGuest(): Guest {
  return {
    exec: refuse,
    spawn: refuse,
    copyIn: refuse,
    copyOut: refuse,
    readFilePaths: refuse,
    readMemoryKills: () => Promise.resolve({ kind: 'unsupported' }),
  };
}

function refuse(): Promise<never> {
  return Promise.reject(new Error('the fake sandbox runs nothing'));
}
