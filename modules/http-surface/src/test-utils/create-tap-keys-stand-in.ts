import type { TapKeysPort } from '../types.ts';

type TapKeyNeeds = NonNullable<Awaited<ReturnType<TapKeysPort['readNeeds']>>>;

export interface TapKeysStandIn extends TapKeysPort {
  // What the transport asked, and what it told while a key was held, in order.
  readonly calls: readonly unknown[];

  // Makes every later key open nothing, as one that was made for an older key does.
  readonly refuseKeys: () => void;
}

// What takes the key of a tap, kept in memory for the transport's tests. It takes any key.
export function createTapKeysStandIn(needs: Readonly<Record<string, TapKeyNeeds>>): TapKeysStandIn {
  const calls: unknown[] = [];
  const state = { isRefusing: false };

  return {
    calls,
    refuseKeys: () => {
      state.isRefusing = true;
    },
    readNeeds: (act) => {
      calls.push({ kind: 'read-needs', operation: act.operation, input: act.input });

      return Promise.resolve(needs[act.operation] ?? null);
    },
    run: async (given, keyFor, work) => {
      calls.push({ kind: 'run', given, keyFor });

      if (state.isRefusing) {
        return { kind: 'refused' };
      }

      const isNewAndDone = await work((actionID) => {
        calls.push({ kind: 'noted', actionID });
      });

      calls.push({ kind: 'ended', isNewAndDone });

      return { kind: 'ran' };
    },
    readCopies: () => {
      calls.push({ kind: 'read-copies' });

      return Promise.resolve({
        salt: 'c2FsdA',
        copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }],
      });
    },
  };
}
