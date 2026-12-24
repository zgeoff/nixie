import type { HTTPTransportOptions } from '../types.ts';

type LocksPort = NonNullable<HTTPTransportOptions['locks']>;

type LockNeeds = NonNullable<Awaited<ReturnType<LocksPort['readNeeds']>>>;

export interface LocksStandIn extends LocksPort {
  // What the transport asked, and what it told while a key was held, in order.
  readonly calls: readonly unknown[];

  // Makes every later key open nothing, as one that was made for an older lock does.
  readonly refuseKeys: () => void;
}

// The secrets service's locks, kept in memory, for the transport's tests. It takes any key.
export function createLocksStandIn(needs: Readonly<Record<string, LockNeeds>>): LocksStandIn {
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
    read: () => {
      calls.push({ kind: 'read' });

      return Promise.resolve({
        salt: 'c2FsdA',
        publicKey: 'public-key-1',
        publicKeyDigest: 'digest-1',
        copies: [{ passkeyID: 'passkey-1', copy: 'copy-1' }],
        recoveryCopy: 'recovery-copy-1',
        recoveryVersion: 1,
        locked: 2,
      });
    },
  };
}
