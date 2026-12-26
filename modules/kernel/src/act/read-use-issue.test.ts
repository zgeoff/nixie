import { expect, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { Policy } from '../types.ts';

async function setupTest() {
  const meterKit = defineFeature<object>()({
    name: 'meter',
    subjects: { charge: { shortIDPrefix: 'chg', forget: 'plain' } },
    migrations: [],
  });

  const charge = meterKit.port(
    async (tx, kind: 'charged' | 'raised') => {
      await tx.append({ kind: `meter.${kind}`, subject: tx.newSubject('meter.charge') });
    },
    { recordsUse: ['meter.charged'] },
  );

  // Appends the same kind, and names none.
  const refund = meterKit.port(async (tx) => {
    await tx.append({ kind: 'meter.charged', subject: tx.newSubject('meter.charge') });
  });

  const shelfKit = defineFeature<object>()({
    name: 'shelf',
    subjects: { book: { shortIDPrefix: 'bok', forget: 'plain' } },
    migrations: [],
  });

  const ownKinds = z.enum(['shown', 'moved', 'shelved']);
  const chargeKinds = z.enum(['charged', 'raised', 'refunded']);

  // The shelf's own port, which names no kind.
  const shelve = shelfKit.port(async (tx) => {
    await tx.append({ kind: 'shelf.shown', subject: tx.newSubject('shelf.book') });
  });

  // A search that says it changes nothing, and appends what the test asks for.
  const search = shelfKit.operation({
    description: 'Searches the shelf.',
    input: z.object({
      own: z.array(ownKinds),
      charges: z.array(chargeKinds),
    }),
    output: z.null(),
    recordsUse: ['shelf.shown'],
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Search the shelf.', fields: [] }),
    apply: async (tx, input) => {
      for (const kind of input.own) {
        await (kind === 'shelved'
          ? shelve(tx.wired)
          : tx.append({ kind: `shelf.${kind}`, subject: tx.newSubject('shelf.book') }));
      }

      for (const kind of input.charges) {
        await (kind === 'refunded' ? refund(tx.wired) : charge(tx.wired, kind));
      }

      return done(null);
    },
  });

  // The log takes only the kinds that some projection lists.
  const keeper = {
    version: 1,
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  };

  const judged: boolean[] = [];

  const policy: Policy = (_wired, input) => {
    judged.push(input.impact.changesData);

    return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
  };

  const testHost = await startTestHost({
    features: [
      meterKit.feature({
        operations: {},
        projections: [
          meterKit.projection({
            name: 'charges',
            kinds: ['meter.charged', 'meter.raised'],
            ...keeper,
          }),
        ],
      }),
      shelfKit.feature({
        operations: { 'shelf.search': search },
        projections: [
          shelfKit.projection({ name: 'books', kinds: ['shelf.shown', 'shelf.moved'], ...keeper }),
        ],
      }),
    ],
    policy,
  });

  const you = testHost.capability();

  return {
    judged,
    find: (
      own: readonly ('shown' | 'moved' | 'shelved')[],
      charges: readonly ('charged' | 'raised' | 'refunded')[],
    ) => you.act('shelf.search', { own: [...own], charges: [...charges] }),
    countKind: async (kind: string) => {
      const payloads = await testHost.readKindPayloads(kind);

      return payloads.length;
    },
  };
}

test('it lets a read append the kinds it counts its use by, and stays a read to the rules', async () => {
  const ctx = await setupTest();
  const searched = await ctx.find(['shown', 'shown'], []);
  const shown = await ctx.countKind('shelf.shown');

  expect({ kind: searched.kind, shown, judged: new Set(ctx.judged) }).toStrictEqual({
    kind: 'done',
    shown: 2,
    judged: new Set([false]),
  });
});

test('it lets a read charge once through a port that names the kind', async () => {
  const ctx = await setupTest();
  const searched = await ctx.find(['shown'], ['charged']);
  const charged = await ctx.countKind('meter.charged');

  expect({ kind: searched.kind, charged }).toStrictEqual({ kind: 'done', charged: 1 });
});

test('it fails a read that appends a kind of its own that it does not name, and leaves no event', async () => {
  const ctx = await setupTest();
  const searched = await ctx.find(['shown', 'moved'], []);
  const shown = await ctx.countKind('shelf.shown');
  const moved = await ctx.countKind('shelf.moved');

  expect({ searched, shown, moved }).toStrictEqual({
    searched: {
      kind: 'failed',
      actionID: expect.any(String),
      reason: 'shelf.search changed data, but its impact says it changes none',
    },
    shown: 0,
    moved: 0,
  });
});

test('it fails a read whose port appends a kind the port does not name, and leaves no event', async () => {
  const ctx = await setupTest();
  const searched = await ctx.find(['shown'], ['charged', 'raised']);
  const charged = await ctx.countKind('meter.charged');
  const raised = await ctx.countKind('meter.raised');

  expect({ kind: searched.kind, charged, raised }).toStrictEqual({
    kind: 'failed',
    charged: 0,
    raised: 0,
  });
});

test('it fails a read whose second port appends a kind that only the first port names', async () => {
  const ctx = await setupTest();
  const searched = await ctx.find([], ['charged', 'refunded']);
  const charged = await ctx.countKind('meter.charged');

  expect({ kind: searched.kind, charged }).toStrictEqual({ kind: 'failed', charged: 0 });
});

test('it fails a read whose own port appends a kind that only the operation names', async () => {
  const ctx = await setupTest();
  const searched = await ctx.find(['shown', 'shelved'], []);
  const shown = await ctx.countKind('shelf.shown');

  expect({ kind: searched.kind, shown }).toStrictEqual({ kind: 'failed', shown: 0 });
});
