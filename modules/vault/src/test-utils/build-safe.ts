import { defineFeature, done } from '@heynixie/kernel';
import type { StandInFill } from '@heynixie/secrets/test-utils';
import { z } from 'zod';
import type { Vault } from '../create-vault.ts';
import { NEW, PAID, REF, REFS, REPLACED } from './constants.ts';

const LABEL = z.object({ label: z.string() });
const LINE = z.object({ line: z.string().nullable() });
const LOCK = z.object({ lockID: z.string() });
const SHED = { origins: ['https://shed.test'], methods: [], placement: { kind: 'typed' } } as const;
const inside = { changesData: true, undoable: false, destinations: [], widensAccess: false };

// A safe whose passwords the vault keeps, and may lock.
export function buildSafe(vault: Vault, fill: StandInFill) {
  const kit = defineFeature<object>()({
    name: 'safe',
    subjects: { task: { shortIDPrefix: 'tsk', forget: 'plain' } },
    migrations: [],
  });

  const passwords = vault.entries;

  return kit.feature({
    projections: [
      kit.projection({
        name: 'tasks',
        version: 1,
        kinds: ['safe.task-opened'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'safe.put': kit.operation({
        description: 'Keeps a password.',
        input: NEW,
        secret: { input: ['value'] },
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Keep a password', fields: [] }),
        apply: async (tx, input) => {
          const added = await passwords.put(
            tx,
            { value: input.value, label: input.label, sites: SHED },
            input.lockWith,
          );

          return done({ ref: added.ref });
        },
      }),
      'safe.replace': kit.operation({
        description: 'Keeps a new password in place of one.',
        input: REPLACED,
        secret: { input: ['value'] },
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Replace a password', fields: [] }),
        apply: async (tx, input) => {
          await passwords.put(tx, { ref: input.ref, value: input.value });

          return done({ ref: input.ref });
        },
      }),
      'safe.make': kit.operation({
        description: 'Makes a password and keeps it.',
        input: LABEL,
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Make a password', fields: [] }),
        apply: async (tx, input) => {
          const made = await passwords.put(tx, { make: {}, label: input.label, sites: SHED });

          return done({ ref: made.ref });
        },
      }),
      'safe.lock': kit.operation({
        description: 'Locks passwords under one key.',
        input: REFS,
        output: LOCK,
        impact: () => inside,
        describe: () => ({ sentence: 'Lock passwords', fields: [] }),
        apply: async (tx, input) => {
          const locked = await passwords.lock(tx, input.refs);

          return done(locked);
        },
      }),
      'safe.sign-in': kit.operation({
        description: 'Types passwords into the page in tab t1.',
        input: REFS,
        output: LINE,
        impact: () => ({
          ...inside,
          destinations: [{ kind: 'host', id: 'shed.test' }],
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Sign in at the shed', fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: REFS,
          retry: { kind: 'never' },
          attempt: async (intent, context) => {
            const report = await fill({
              attempt: context,
              tab: 't1',
              fields: intent.refs.map((ref, index) => ({
                control: `E${String(index + 1)}`,
                secret: passwords.seal(ref),
              })),
              submit: 'E9',
            });

            return report.kind;
          },
          record: (_tx, _intent, outcome) => {
            const answer = outcome.kind === 'done' ? done({ line: outcome.sent }) : undefined;

            return Promise.resolve(answer);
          },
        },
      }),
      'safe.pay': kit.operation({
        description: 'Types a card into the page in the tab vue_1, at the shop.',
        input: PAID,
        output: LINE,
        impact: (input) => ({
          ...inside,
          destinations: [{ kind: 'host', id: input.shop }],
          uses: [],
          price: 0,
        }),
        describe: () => ({ sentence: 'Pay at the shop', fields: [] }),
        apply: async (tx, input) => {
          const card = await vault.readCard(tx.wired, input.entryID);

          return tx.send(REFS.parse(card));
        },
        send: {
          intent: REFS,
          retry: { kind: 'never' },
          waitMs: 10_000,
          attempt: async (intent, context) => {
            const card = vault.sealCard(intent);

            const report = await fill({
              attempt: context,
              tab: 'vue_1',
              fields: [
                { control: 'E1', secret: card.number },
                { control: 'E2', secret: card.expiry },
                { control: 'E3', secret: card.code },
              ],
              submit: 'E9',
            });

            return report.kind;
          },
          record: (_tx, _intent, outcome) => {
            const answer = outcome.kind === 'done' ? done({ line: outcome.sent }) : undefined;

            return Promise.resolve(answer);
          },
        },
      }),
      'safe.unlock': kit.operation({
        description: 'Unlocks a password.',
        input: REF,
        output: REF,
        impact: () => inside,
        describe: () => ({ sentence: 'Unlock a password', fields: [] }),
        apply: async (tx, input) => {
          await passwords.unlock(tx, input.ref);

          return done(input);
        },
      }),
    },
  });
}
