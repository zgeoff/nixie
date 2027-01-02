import { createKernelPorts, defineFeature, done } from '@heynixie/kernel';
import { manualClock, startTestHost } from '@heynixie/kernel/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createVault } from '../create-vault.ts';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { buildVaultParts } from './build-vault-parts.ts';

const REF = z.object({ ref: z.string() });

const TYPED = {
  origins: ['https://shed.test'],
  methods: [],
  placement: { kind: 'typed' },
} as const;

const SENT = {
  origins: ['https://shed.test'],
  methods: ['GET'],
  placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
} as const;

const widening = { changesData: true, undoable: false, destinations: [], widensAccess: true };

// A shed that keeps a door password, which it locks, and a gate key that a request carries.
export async function startGateHost() {
  const ports = createKernelPorts();
  const parts = buildVaultParts();

  const vault = createVault({
    ...parts.options,
    clock: manualClock(0),
    isPasskeyLive: () => Promise.resolve(true),
    hasPasskeyEnded: () => Promise.resolve(false),
    readAskedAction: ports.readAskedAction,
    readActionWork: ports.readActionWork,
    opens: {
      'shed.keep-gate-key': (_wired, input) => Promise.resolve([REF.parse(input).ref]),
      'shed.make-gate-key': (_wired, input) => Promise.resolve([REF.parse(input).ref]),
    },
  });

  const service = secrets.create({
    browsers: buildTestBrowsers(),
    alsoKnown: new Set(),
    keyHolder: vault.keyHolder,
  });

  const kit = defineFeature<object>()({
    name: 'shed',
    subjects: {},
    migrations: [],
  });

  const keys = vault.entries;

  const feature = kit.feature({
    operations: {
      'shed.lock-door': kit.operation({
        description: 'Keeps the door password and locks it.',
        input: z.object({}),
        output: REF,
        impact: () => widening,
        describe: () => ({ sentence: 'Lock the door password', fields: [] }),
        apply: async (tx) => {
          const kept = await keys.put(tx, {
            value: 'sow-deep-at-dawn',
            label: 'door',
            sites: TYPED,
          });

          await keys.lock(tx, [kept.ref]);

          return done({ ref: kept.ref });
        },
      }),
      'shed.keep-gate-key': kit.operation({
        description: 'Keeps the gate key under the lock of the door password.',
        input: REF,
        output: REF,
        impact: () => widening,
        describe: () => ({ sentence: 'Keep the gate key', fields: [] }),
        apply: async (tx, input) => {
          const kept = await keys.put(
            tx,
            { value: 'gate-key-in-a-header', label: 'gate', sites: SENT },
            input.ref,
          );

          return done({ ref: kept.ref });
        },
      }),
      'shed.make-gate-key': kit.operation({
        description: 'Makes a gate key and keeps it under the lock of the door password.',
        input: REF,
        output: REF,
        impact: () => widening,
        describe: () => ({ sentence: 'Make a gate key', fields: [] }),
        apply: async (tx, input) => {
          const kept = await keys.put(tx, { make: {}, label: 'gate', sites: SENT }, input.ref);

          return done({ ref: kept.ref });
        },
      }),
      'shed.send-door': kit.operation({
        description: 'Lets a request carry the door password.',
        input: REF,
        output: REF,
        impact: () => widening,
        describe: () => ({ sentence: 'Send the door password', fields: [] }),
        apply: async (tx, input) => {
          await keys.put(tx, { ref: input.ref, sites: SENT });

          return done(input);
        },
      }),
    },
  });

  const host = await startTestHost({
    features: [feature, vault.feature],
    services: [service, ...parts.services],
    ports,
  });

  const you = host.capability();
  const client = createTestLockClient();
  const passkey = { kind: 'passkey', passkeyID: 'fern' } as const;

  const needs = await host.host.readPorts((wired) =>
    vault.readLockNeeds(wired, { operation: 'vault.set-up-lock', input: {} }),
  );

  invariant(needs, 'a set-up needs the salt');

  await you.act('vault.set-up-lock', {
    publicKey: client.publicKey,
    passkeyID: 'fern',
    copy: client.sealCopy(client.privateKey, passkey, needs.salt),
    recoveryCopy: client.sealCopy(
      client.privateKey,
      { kind: 'recovery', code: 'code-moss' },
      needs.salt,
    ),
  });

  return {
    lockDoor: async () => {
      const locked = await you.act('shed.lock-door', {});

      invariant(locked.kind === 'done', () => `the lock ended ${JSON.stringify(locked)}`);

      return locked.value.ref;
    },

    // Keeps a gate key with the key of the door's lock, as a tap brings it.
    keepGateKey: async (
      ref: string,
      operation: 'shed.keep-gate-key' | 'shed.make-gate-key' = 'shed.keep-gate-key',
    ) => {
      const opening = await host.host.readPorts((wired) =>
        vault.readLockNeeds(wired, { operation, input: { ref } }),
      );

      const copy = opening?.copies[0]?.copy;

      invariant(opening?.opens && copy !== undefined, 'the act opens the lock');

      const privateKey = client.openCopy(copy, passkey, opening.salt);

      invariant(privateKey, 'the copy opens');

      const key = client.openSealedKey(opening.opens.sealedKey, privateKey);

      invariant(key !== null, 'the key of the lock opens');

      await vault.runWithTapKey(
        host.host.readPorts,
        { keyID: opening.opens.keyID, key, passkeyID: 'fern' },
        opening.for,
        async (noteAction) => {
          const result = await you.act(operation, { ref }, { onStarted: noteAction });

          return result.kind === 'done';
        },
      );
    },
    sendDoor: (ref: string) => you.act('shed.send-door', { ref }),
    readKept: async () => {
      const list = await host.read(feature, (tx) => keys.list(tx));

      return list.kept.map((kept) => ({
        label: kept.label,
        isLocked: kept.keyID !== null,
        sites: kept.sites,
      }));
    },
  };
}
