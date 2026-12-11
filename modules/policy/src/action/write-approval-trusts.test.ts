import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import type { ProposalAnswerInput } from '@heynixie/proposals';
import { buildMockSharedProposal } from '@heynixie/proposals/test-utils';
import invariant from 'tiny-invariant';
import type { PlaceContext, PlaceLevelResult, PlaceLevelWrite } from '../place/place-context';
import { placesProjection } from '../place/places-projection';
import type { PlaceKey } from '../place/types';
import type { AskCause } from '../types';
import { buildActionHash } from './build-action-hash';
import { buildActionProposalInput } from './build-action-proposal-input';
import { makeActionProposalHandler } from './make-action-proposal-handler';

interface HeldCall {
  readonly tool: string;
  readonly cause?: AskCause;
  readonly input: JSONObject;
  readonly destinations: readonly string[];
  readonly effects?: readonly ('fetch' | 'send' | 'policy_widen')[];
}

async function setupTest() {
  const started = await startTestLog();

  const log = { ...started.log, projections: [...started.log.projections, placesProjection] };
  const queued: string[] = [];
  const writtenRules: unknown[] = [];

  // the place rules and the directory are written by the definitions module, so the policy module
  // sees only the request that an answer makes of it
  const requests: PlaceLevelWrite[] = [];

  const result: { current: PlaceLevelResult } = {
    current: { status: 'added', placeID: 'place-1' },
  };

  const placeContext: PlaceContext = {
    log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    runInForce: () => Promise.resolve(),
    writeLevel: (_tx, write) => {
      requests.push(write);

      return Promise.resolve(result.current);
    },
  };

  const handler = makeActionProposalHandler({
    log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    readPlaces: () => placeContext,
    writeThreadRecord: () => Promise.resolve(),
    writeRule: (_tx, change) => {
      writtenRules.push(change);

      return Promise.resolve();
    },
    queueApproved: (_tx, approved) => {
      queued.push(approved.tool);

      return Promise.resolve('action-1');
    },
    readHeldAction: () => Promise.resolve(null),
    failHeld: () => Promise.resolve(),
    runAfterRule: () => Promise.resolve(),
    writeSuggestedRuleDecline: () => Promise.resolve(),
    runSuggestedRuleCheck: () => Promise.resolve(),
  });

  return {
    log,
    placeContext,
    queued,
    requests,
    writtenRules,
    answerLevel: (next: PlaceLevelResult) => {
      result.current = next;
    },
    site: { kind: 'site', domain: 'tickets.example.com', subdomains: false } satisfies PlaceKey,
    proposal: {
      places: [
        { place: 'tickets.example.com', trust: 'act', why: 'You book here every week.' },
        { place: '*.library.example.org', trust: 'read', why: 'Your library splits its catalog.' },
      ],
    },
    hold: async (call: HeldCall) => {
      const destinations = call.destinations.map((value) => ({ value }));

      const actionHash = buildActionHash({
        tool: call.tool,
        input: call.input,
        destinations: [...call.destinations],
      });

      const proposed = buildActionProposalInput({
        definitions: { snapshotHash: 'snapshot-1' },
        thread: 'conversation',
        callSequence: 1,
        tool: call.tool,
        actionHash,
        effects: call.effects ?? ['fetch'],
        cause: call.cause ?? 'no_rule',
        input: call.input,
        destinations,
      });

      const [written] = await writeRecords(log, [proposed.record]);

      const row = buildMockSharedProposal({
        id: proposed.proposalID,
        thread: 'conversation',
        createdSequence: written?.sequence ?? 0,
        actionHash,
      });

      return {
        row,
        readBody: async () => {
          const bodies = await handler.readBodies(log.writer.db, [row]);

          return bodies.get(row.id);
        },
        readHashes: () => handler.readHashes(log.writer.db, row),
        approve: (answer: Partial<ProposalAnswerInput>) =>
          withWriteTransaction(log.writer, (tx) =>
            handler.approve(
              { tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() },
              row,
              {
                proposalID: row.id,
                actionHash,
                choice: 'approve',
                identityID: 'identity-1',
                ...answer,
              },
            ),
          ),
      };
    },
  };
}

test('it offers to trust the one place that every destination of a held call names', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'web.fetch',
    input: { url: 'https://tickets.example.com/open' },
    destinations: ['https://tickets.example.com/open', 'tickets.example.com'],
  });

  const body = await held.readBody();
  const hashes = await held.readHashes();

  invariant(body?.place, 'the card offers the place');

  expect({ place: body.place, hashes: hashes.place }).toStrictEqual({
    place: {
      words: 'tickets.example.com',
      readHash: expect.toBeString(),
      actHash: expect.toBeString(),
    },
    hashes: { read: body.place.readHash, act: body.place.actHash },
  });
});

test('it offers no place for a call whose destinations are in two places', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'web.fetch',
    input: {},
    destinations: ['tickets.example.com', 'news.example.net'],
  });

  const hashes = await held.readHashes();

  expect(hashes.place).toBeNull();
});

test('it offers the place for an ask that a rule made', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'web.fetch',
    cause: 'ask_rule',
    input: {},
    destinations: ['tickets.example.com'],
  });

  const hashes = await held.readHashes();

  expect(hashes.place).toStrictEqual({ read: expect.toBeString(), act: expect.toBeString() });
});

test('it asks for the place at the level of the answer, queues the call and writes no rule', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'web.fetch',
    input: { url: 'https://tickets.example.com/open' },
    destinations: ['tickets.example.com'],
  });

  const hashes = await held.readHashes();
  const outcome = await held.approve({ trust: 'read', placeHash: hashes.place?.read });

  expect({
    outcome: outcome.status === 'done' ? outcome.result : outcome,
    queued: ctx.queued,
    writtenRules: ctx.writtenRules,
    requests: ctx.requests,
  }).toStrictEqual({
    outcome: { proposalID: held.row.id, state: 'approved' },
    queued: ['web.fetch'],
    writtenRules: [],
    requests: [
      { key: ctx.site, level: 'read', addedBy: 'card', isUnblocking: false, isLowering: false },
    ],
  });
});

test('it never lifts a block or lowers a level for the answer of a card', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'computer.screen_click',
    input: { x: 1, y: 2 },
    destinations: ['tickets.example.com'],
    effects: ['send'],
  });

  await held.approve({ trust: 'act' });

  expect(ctx.requests.map((request) => [request.isUnblocking, request.isLowering])).toStrictEqual([
    [false, false],
  ]);
});

test('it refuses a trust answer for a place that is blocked now, and queues nothing', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'web.fetch',
    input: {},
    destinations: ['tickets.example.com'],
  });

  ctx.answerLevel({ status: 'blocked' });

  const outcome = await held.approve({ trust: 'read' });

  expect({ outcome, queued: ctx.queued }).toStrictEqual({
    outcome: { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: 'place_blocked' } },
    queued: [],
  });
});

test('it refuses a trust answer for a call that carried no offer', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'web.fetch',
    input: {},
    destinations: ['tickets.example.com', 'news.example.net'],
  });

  const outcome = await held.approve({ trust: 'read' });

  expect(outcome).toStrictEqual({
    status: 'refused',
    refusal: { error: 'NOT_ALLOWED', reason: 'no_place_offer' },
  });
});

test('it lists each proposed place in words with its level and reason, with no place offer', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'place.propose',
    cause: 'always_ask',
    input: ctx.proposal,
    destinations: [],
    effects: ['policy_widen'],
  });

  const body = await held.readBody();

  expect({ places: body?.places, place: body?.place }).toStrictEqual({
    places: [
      { words: 'tickets.example.com', trust: 'act', why: 'You book here every week.' },
      {
        words: 'library.example.org and every subdomain',
        trust: 'read',
        why: 'Your library splits its catalog.',
      },
    ],
    place: undefined,
  });
});

test('it asks for every place of an approved proposal at its level, and may lift a block', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'place.propose',
    cause: 'always_ask',
    input: ctx.proposal,
    destinations: [],
    effects: ['policy_widen'],
  });

  await held.approve({});

  expect(ctx.requests).toStrictEqual([
    { key: ctx.site, level: 'act', addedBy: 'proposal', isUnblocking: true, isLowering: false },
    {
      key: { kind: 'site', domain: 'library.example.org', subdomains: true },
      level: 'read',
      addedBy: 'proposal',
      isUnblocking: true,
      isLowering: false,
    },
  ]);
});

test('it asks for only the ticked places of an approved proposal', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'place.propose',
    cause: 'always_ask',
    input: ctx.proposal,
    destinations: [],
    effects: ['policy_widen'],
  });

  await held.approve({ tickedPlaces: [1] });

  expect(ctx.requests.map((request) => request.key)).toStrictEqual([
    { kind: 'site', domain: 'library.example.org', subdomains: true },
  ]);
});

test('it asks for no place for a proposal that ticks nothing', async () => {
  const ctx = await setupTest();

  const held = await ctx.hold({
    tool: 'place.propose',
    cause: 'always_ask',
    input: ctx.proposal,
    destinations: [],
    effects: ['policy_widen'],
  });

  await held.approve({ tickedPlaces: [] });

  expect(ctx.requests).toStrictEqual([]);
});
