import { expect, test } from 'bun:test';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { buildPaintingTool, buildTool } from '../test-utils/build-tool.ts';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import type { StandInOptions } from '../test-utils/create-stand-in.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';

async function setupTest(options: Pick<StandInOptions, 'speaks' | 'tools'>) {
  const server = createStandIn({ key: 'pear-pear-pear-pear', ...options });

  // The tools that the rules ask about, and what the rules read of each call.
  const asking = new Set<string>();
  const judged = new Map<string, unknown>();

  // Takes the place of the server's own answer to a call, once a test sets it.
  const outside: {
    answer: ((request: Request) => Promise<Response>) | null;

    // Answers nothing at all.
    isSilent: boolean;
  } = { answer: null, isSilent: false };

  const ctx = await startOrchardHost({
    findSite: () => (request) => {
      if (outside.isSilent) {
        return new Promise(() => {});
      }

      return request.headers.get('mcp-method') === 'tools/call' && outside.answer !== null
        ? outside.answer(request)
        : server.answerRequest(request);
    },
    policy: (_wired, input) => {
      if (input.operation.startsWith('orchard.')) {
        judged.set(input.operation, input.impact);
      }

      return Promise.resolve({
        kind: asking.has(input.operation) && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      });
    },
  });

  await ctx.you().act('mcp.connect', {
    server: 'orchard',
    url: 'https://orchard.example/mcp',
    key: 'pear-pear-pear-pear',
  });

  await waitForQuiet();

  // The listing is over, so what comes next is the test's own.
  const listedCount = server.requests.length;

  return {
    ...ctx,
    server,
    asking,
    judged,
    outside,
    readSent: () => server.requests.slice(listedCount).map((request) => request.method),
  };
}

test('it saves each picture of an answer as a file, and returns the texts beside it', async () => {
  const ctx = await setupTest({ tools: [buildPaintingTool()] });
  const painted = await ctx.you().actByName('orchard.paint', {});
  const saved = await ctx.host.readKindPayloads('files.saved');

  expect({ painted, saved }).toMatchObject({
    painted: {
      kind: 'done',
      value: { text: 'The orchard at noon.', pictures: [expect.any(String)] },
    },
    saved: [{ kind: 'present', payload: { name: 'paint-1.png' } }],
  });
});

test('it returns the rest of an answer whose picture it can not store, and counts the picture', async () => {
  const ctx = await setupTest({ tools: [buildPaintingTool()] });

  ctx.breakStorage();

  const painted = await ctx.you().actByName('orchard.paint', {});

  expect(painted).toMatchObject({
    kind: 'done',
    value: {
      text: 'The orchard at noon.\n\n[nixie left out 1 part of the answer]',
      pictures: [],
    },
  });
});

test('it says that nothing changed when an older server is silent through the handshake', async () => {
  const ctx = await setupTest({ tools: [buildTool()], speaks: 'older' });

  ctx.outside.isSilent = true;

  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  await ctx.advance(60_000);

  const pruned = await pruning;

  expect(pruned).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(pruned).not.toHaveProperty('outcome.mayHaveGone');
});

test('it loses the pictures of a call that is forgotten', async () => {
  const ctx = await setupTest({ tools: [buildPaintingTool()] });
  const painted = await ctx.you().actByName('orchard.paint', {});

  invariant('actionID' in painted, painted.kind);

  await ctx.you().act('kernel.forget', {
    subject: { type: 'kernel.action', id: painted.actionID },
  });

  await waitForQuiet();

  const saved = await ctx.host.readKindPayloads('files.saved');

  expect(saved.map((payload) => payload.kind)).toStrictEqual(['erased']);
});

test('it calls a tool of a server that speaks the older form, after a handshake of its own', async () => {
  const ctx = await setupTest({ tools: [buildTool()], speaks: 'older' });
  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect({ pruned, sent: ctx.readSent() }).toMatchObject({
    pruned: { kind: 'done', value: { text: '{"tree":"pear"}', pictures: [] } },
    sent: ['initialize', 'notifications/initialized', 'tools/call'],
  });
});

test('it sends a call once, in the form that the listing worked in', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  // A server that suddenly answers as an older one would.
  ctx.outside.answer = () => Promise.resolve(new Response('no', { status: 400 }));

  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect({ pruned, sent: ctx.readSent() }).toMatchObject({
    pruned: {
      kind: 'sent',
      outcome: {
        kind: 'failed',
        reason: 'the server refused the request with status 400',
        mayHaveGone: true,
      },
    },
    sent: [],
  });
});

test('it refuses a call to an older server with nothing changed when the handshake fails', async () => {
  const ctx = await setupTest({ tools: [buildTool()], speaks: 'older' });

  ctx.server.setKey('plum-plum-plum-plum');

  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect(pruned).toMatchObject({
    kind: 'sent',
    outcome: {
      kind: 'failed',
      reason: 'the call never left, because the server refused to start a session, with status 401',
    },
  });

  expect(pruned).not.toHaveProperty('outcome.mayHaveGone');
});

test('it gives up on an answer that trickles in once 60 seconds are over', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  const asked = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();

  ctx.outside.answer = () =>
    Promise.resolve(
      new Response(new ReadableStream<Uint8Array>({ start: asked.resolve }), {
        headers: { 'content-type': 'text/event-stream' },
      }),
    );

  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  const stream = await asked.promise;

  await ctx.advance(59_000);

  stream.enqueue(new TextEncoder().encode(': still pruning\n\n'));

  await ctx.advance(1000);

  const pruned = await pruning;

  expect(pruned).toMatchObject({ kind: 'sent', outcome: { kind: 'unknown' } });
});

test('it makes the card of a call stale when its tool changes while the card waits', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.asking.add('orchard.prune');

  await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  const card = await ctx.readCard();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.advance(60 * 60_000);

  const answered = await ctx.you().act('kernel.answer', { ...card, choice: 'approve' });

  expect({ answered, sent: ctx.readSent() }).toMatchObject({
    answered: { value: { kind: 'stale' } },
    sent: ['tools/list'],
  });
});

test('it refuses a call that waited out a pause while its tool changed', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  await ctx.you().act('kernel.pause', {});

  const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.advance(60 * 60_000);
  await ctx.you().act('kernel.resume', {});

  await waitForQuiet();

  invariant('actionID' in waiting, waiting.kind);

  const ended = await ctx.you().act('kernel.result', { actionID: waiting.actionID });

  expect({ waiting: waiting.kind, ended, sent: ctx.readSent() }).toMatchObject({
    waiting: 'sending',
    ended: {
      value: {
        result: {
          outcome: {
            reason: 'orchard.prune changed since this call was made, so make it again',
          },
        },
      },
    },
    sent: ['tools/list'],
  });
});

test('it refuses a call before it leaves while the server can not be reached, and says when nixie tries next', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.server.setKey('plum-plum-plum-plum');
  ctx.asking.add('orchard.prune');

  await ctx.advance(60 * 60_000);

  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect({ pruned, sent: ctx.readSent() }).toMatchObject({
    pruned: {
      kind: 'refused',
      refusal: { kind: 'unavailable', why: 'unreachable', nextTryAtMs: 60 * 60_000 + 60_000 },
      sentence: "nixie can't reach orchard now, and keeps trying.",
    },
    sent: [],
  });
});

test('it tells the rules the server and its host, and what its hints say of the tool', async () => {
  const ctx = await setupTest({
    tools: [
      buildTool({ name: 'look', annotations: { readOnlyHint: true } }),
      buildTool(),
      buildTool({ name: 'gather', annotations: { destructiveHint: false } }),
    ],
  });

  await ctx.you().actByName('orchard.look', {});
  await ctx.you().actByName('orchard.prune', {});
  await ctx.you().actByName('orchard.gather', {});

  const shared = {
    destinations: [
      { kind: 'server', id: 'orchard' },
      { kind: 'host', id: 'orchard.example' },
    ],
    contacts: [{ origin: 'https://orchard.example', within: null }],
  };

  expect([...ctx.judged.values()]).toMatchObject([
    { changesData: false, undoable: true, ...shared },
    { changesData: true, undoable: false, ...shared },
    { changesData: true, undoable: true, ...shared },
  ]);
});

test('it returns the data of a tool that lists an output form, by the names of the server', async () => {
  const ctx = await setupTest({
    tools: [
      {
        listing: {
          name: 'count',
          inputSchema: { type: 'object' },
          outputSchema: { type: 'object', properties: { trees: { type: 'integer' } } },
        },
        answer: () => ({
          content: [{ type: 'text', text: '{"trees":3}' }],
          structuredContent: { trees: 3 },
        }),
      },
    ],
  });

  const counted = await ctx.you().actByName('orchard.count', {});

  expect(counted).toMatchObject({
    kind: 'done',
    value: { text: '', data: { trees: 3 }, pictures: [] },
  });
});
