import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { toolOverridesSchema } from '../corrections/tool-overrides-schema.ts';
import { buildPaintingTool, buildTool } from '../test-utils/build-tool.ts';
import { createStandIn } from '../test-utils/create-stand-in.ts';
import type { StandInOptions } from '../test-utils/create-stand-in.ts';
import { readToolArguments } from '../test-utils/read-tool-arguments.ts';
import { startOrchardHost } from '../test-utils/start-orchard-host.ts';
import { withSignInSites } from '../test-utils/with-sign-in-sites.ts';

interface SetupOptions extends Pick<StandInOptions, 'speaks' | 'tools'> {
  // The setting mcp_tool_overrides, as the user writes it.
  readonly corrections?: JsonObject;
}

async function setupTest(options: SetupOptions) {
  const { corrections = {}, ...standIn } = options;
  const server = createStandIn({ key: 'pear-pear-pear-pear', ...standIn });

  // The tools that the rules ask about, and what the rules read of each call.
  const asking = new Set<string>();
  const judged = new Map<string, unknown>();

  // The arguments of each call that reached the server.
  const inputs: unknown[] = [];

  // Takes the place of the server's own answer to a call, once a test sets it.
  const outside: {
    answer: ((request: Request) => Promise<Response>) | null;

    // Each request waits for it before it gets an answer.
    gate: Promise<unknown>;
  } = { answer: null, gate: Promise.resolve() };

  const ctx = await startOrchardHost({
    findSite: withSignInSites(() => async (request) => {
      await outside.gate;

      const input = await readToolArguments(request);

      if (input === null) {
        return server.answerRequest(request);
      }

      inputs.push(input);

      return outside.answer === null ? server.answerRequest(request) : outside.answer(request);
    }),
    policy: (_wired, input) => {
      if (input.operation.startsWith('orchard.')) {
        judged.set(input.operation, input.impact);
      }

      return Promise.resolve({
        kind: asking.has(input.operation) && input.check.kind === 'new' ? 'ask' : 'allow',
        reason: { text: 'ruled', credits: [] },
      });
    },
    mcp: { settings: { toolOverrides: toolOverridesSchema.parse(corrections) } },
  });

  await ctx.connectServer();

  // The listing is over, so what comes next is the test's own.
  const listedCount = server.requests.length;

  return {
    ...ctx,
    server,
    asking,
    judged,
    inputs,
    outside,
    readSent: () => server.requests.slice(listedCount).map((request) => request.method),

    // The cards that wait, by what each asks.
    readAsked: async () => {
      const listed = await ctx.you().act('kernel.questions', { state: 'open' });

      return listed.kind === 'done' ? listed.value : [];
    },

    // Says yes to the one card that waits, and lets what follows end.
    approve: async () => {
      await ctx.you().act('kernel.answer', { ...(await ctx.readCard()), choice: 'approve' });

      await waitForQuiet();
    },
    readOutcome: async (call: object) => {
      invariant('actionID' in call && typeof call.actionID === 'string', JSON.stringify(call));

      const read = await ctx.you().actByName('kernel.result', { actionID: call.actionID });

      return read;
    },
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

  ctx.outside.gate = new Promise(() => {});

  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  await ctx.advance(60_000);

  const answered = await pruning;
  const pruned = await ctx.readOutcome(answered);

  expect(pruned).toMatchObject({ value: { result: { outcome: { kind: 'failed' } } } });
  expect(pruned).not.toHaveProperty('value.result.outcome.mayHaveGone');
});

test('it forgets a tool call after the user disconnects the server', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });
  const call = await ctx.you().actByName('orchard.prune', { tree: 'plum' });

  invariant('actionID' in call, call.kind);

  await ctx.you().act('mcp.disconnect', { server: 'orchard' });

  const forgotten = await ctx.you().act('kernel.forget', {
    subject: { type: 'kernel.action', id: call.actionID },
  });

  expect(forgotten.kind).toBe('done');
});

test('it keeps the saved pictures when the user forgets a call', async () => {
  const ctx = await setupTest({ tools: [buildPaintingTool()] });
  const painted = await ctx.you().actByName('orchard.paint', {});

  invariant('actionID' in painted, painted.kind);

  await ctx.you().act('kernel.forget', {
    subject: { type: 'kernel.action', id: painted.actionID },
  });

  await waitForQuiet();

  const saved = await ctx.host.readKindPayloads('files.saved');

  expect(saved.map((payload) => payload.kind)).toStrictEqual(['present']);
});

test('it calls a tool of a server that speaks the older form, after a handshake of its own', async () => {
  const ctx = await setupTest({ tools: [buildTool()], speaks: 'older' });
  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect({ pruned, sent: ctx.readSent() }).toMatchObject({
    pruned: { kind: 'done', value: { text: '{"tree":"pear"}', pictures: [] } },
    sent: ['initialize', 'notifications/initialized', 'tools/call'],
  });
});

test('it asks before a call goes to a tool that changed during the handshake', async () => {
  const ctx = await setupTest({ tools: [buildTool()], speaks: 'older' });

  const handshake = Promise.withResolvers<null>();

  // The next listing comes due within the time that a call has.
  await ctx.advance(30_000);

  ctx.outside.gate = handshake.promise;
  void ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  // That listing gets its answer while the handshake still waits.
  ctx.outside.gate = Promise.resolve();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.advance(31_000);
  await ctx.openThread('later');

  await waitForQuiet();

  handshake.resolve(null);

  await waitForQuiet();

  expect({ asked: await ctx.readAsked(), inputs: ctx.inputs }).toMatchObject({
    asked: [
      {
        description: {
          value: {
            sentence: 'orchard.prune changed after this call was made. Run it as it is now?',
          },
        },
      },
    ],
    inputs: [],
  });
});

test('it sends nothing to a tool that changed back during the handshake', async () => {
  const ctx = await setupTest({ tools: [buildTool()], speaks: 'older' });

  await ctx.you().act('kernel.pause', {});

  const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.lookAgain();
  await ctx.you().act('kernel.resume', {});

  await waitForQuiet();

  const handshake = Promise.withResolvers<null>();

  // The next listing comes due within the time that a call has.
  await ctx.advance(30_000);

  ctx.outside.gate = handshake.promise;

  await ctx.you().act('kernel.answer', { ...(await ctx.readCard()), choice: 'approve' });

  await waitForQuiet();

  // That listing gets its answer while the handshake still waits.
  ctx.outside.gate = Promise.resolve();

  ctx.server.setTools([buildTool()]);

  await ctx.advance(31_000);
  await ctx.openThread('later');

  await waitForQuiet();

  handshake.resolve(null);

  await waitForQuiet();

  expect({ ended: await ctx.readOutcome(waiting), inputs: ctx.inputs }).toMatchObject({
    ended: {
      value: {
        result: {
          outcome: { kind: 'failed', reason: 'orchard.prune changed as the call was leaving' },
        },
      },
    },
    inputs: [],
  });
});

test('it sends a call once, in the form that the listing worked in', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  // A server that suddenly answers as an older one would.
  ctx.outside.answer = () => Promise.resolve(new Response('no', { status: 400 }));

  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect({ pruned, sent: ctx.inputs.length }).toMatchObject({
    pruned: {
      kind: 'sent',
      outcome: {
        kind: 'failed',
        reason: 'the server refused the request with status 400',
        mayHaveGone: true,
      },
    },
    sent: 1,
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

  const answered = await pruning;
  const pruned = await ctx.readOutcome(answered);

  expect(pruned).toMatchObject({ value: { result: { outcome: { kind: 'unknown' } } } });
});

test('it lets the caller go on after 10 seconds, and gives the later answer as the result of the call', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  const gate = Promise.withResolvers<null>();

  ctx.outside.answer = async (request) => {
    await gate.promise;

    return ctx.server.answerRequest(request);
  };

  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  await ctx.advance(10_000);

  const pruned = await pruning;

  gate.resolve(null);

  await waitForQuiet();

  expect({ pruned, later: await ctx.readOutcome(pruned) }).toMatchObject({
    pruned: { kind: 'sending' },
    later: { value: { result: { kind: 'done', value: { text: '{"tree":"pear"}' } } } },
  });
});

test.each([
  ['the page was open before the change', true],
  ['the page was opened after it', false],
])(
  'it tells the user that the tool of a waiting call changed, and asks once more, when %s',
  async (_name, isOpenBefore) => {
    const ctx = await setupTest({ tools: [buildTool()] });

    ctx.asking.add('orchard.prune');

    const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });
    const early = await ctx.readCard();

    ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

    await ctx.lookAgain();

    const late = await ctx.readCard();

    await ctx.you().act('kernel.answer', { ...(isOpenBefore ? early : late), choice: 'approve' });

    await waitForQuiet();

    const asked = await ctx.readAsked();

    const sentBefore = ctx.inputs.length;

    await ctx.approve();

    expect({
      asked,
      sentBefore,
      ended: await ctx.readOutcome(waiting),
      left: await ctx.readAsked(),
      inputs: ctx.inputs,
    }).toMatchObject({
      asked: [
        {
          description: {
            value: {
              sentence: 'orchard.prune changed after this call was made. Run it as it is now?',
              fields: [
                { label: 'What it says it does now', value: 'Fells a tree.' },
                { label: 'What it may do now', value: "Change things, and that can't be undone" },
                { label: 'Input tree', value: 'pear' },
              ],
            },
          },
        },
      ],
      sentBefore: 0,
      ended: { value: { result: { kind: 'done' } } },
      left: [],
      inputs: [{ tree: 'pear' }],
    });
  },
);

test('it tells the user of a changed tool after a restart, and asks no third time after another', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.asking.add('orchard.prune');

  const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.lookAgain();
  await ctx.restart();
  await ctx.approve();

  const asked = await ctx.readAsked();

  await ctx.restart();
  await ctx.approve();

  expect({
    asked,
    ended: await ctx.readOutcome(waiting),
    left: await ctx.readAsked(),
    inputs: ctx.inputs,
  }).toMatchObject({
    asked: [
      {
        description: {
          value: {
            sentence: 'orchard.prune changed after this call was made. Run it as it is now?',
          },
        },
      },
    ],
    ended: { value: { result: { kind: 'done' } } },
    left: [],
    inputs: [{ tree: 'pear' }],
  });
});

test('it tells the user of a tool that changed after a yes that a pause kept', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.asking.add('orchard.prune');

  await ctx.you().actByName('orchard.prune', { tree: 'pear' });
  await ctx.you().act('kernel.pause', {});
  await ctx.approve();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.lookAgain();
  await ctx.you().act('kernel.resume', {});

  await waitForQuiet();

  const asked = await ctx.readAsked();

  const sentBefore = ctx.inputs.length;

  await ctx.approve();

  expect({ asked, sentBefore, left: await ctx.readAsked(), inputs: ctx.inputs }).toMatchObject({
    asked: [
      {
        description: {
          value: {
            sentence: 'orchard.prune changed after this call was made. Run it as it is now?',
          },
        },
      },
    ],
    sentBefore: 0,
    left: [],
    inputs: [{ tree: 'pear' }],
  });
});

test.each([
  ['approves', 'approve'],
  ['rejects', 'reject'],
] as const)(
  'it keeps no question of a call that ended once the user %s it',
  async (_name, choice) => {
    const ctx = await setupTest({ tools: [buildTool()] });

    ctx.asking.add('orchard.prune');

    await ctx.you().actByName('orchard.prune', { tree: 'pear' });

    ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

    await ctx.lookAgain();
    await ctx.approve();
    await ctx.you().act('kernel.answer', { ...(await ctx.readCard()), choice });

    await waitForQuiet();

    const kept = await ctx.host.readKindPayloads('mcp.call-asked');

    expect(kept).toMatchObject([
      { payload: { ask: { kind: 'changed' } } },
      { payload: { ask: null } },
    ]);
  },
);

test('it asks again about each further change of the tool', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.asking.add('orchard.prune');

  await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.lookAgain();
  await ctx.approve();

  ctx.server.setTools([buildTool({ description: 'Burns a tree.' })]);

  await ctx.lookAgain();
  await ctx.approve();

  expect({ asked: await ctx.readAsked(), inputs: ctx.inputs }).toMatchObject({
    asked: [
      {
        description: {
          value: {
            fields: [{ value: 'Burns a tree.' }, expect.anything(), expect.anything()],
          },
        },
      },
    ],
    inputs: [],
  });
});

test('it sends a waiting call on one yes when only another tool changed', async () => {
  const ctx = await setupTest({ tools: [buildTool(), buildTool({ name: 'graft' })] });

  ctx.asking.add('orchard.prune');

  await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([buildTool(), buildTool({ name: 'graft', description: 'Joins 2 trees.' })]);

  await ctx.lookAgain();
  await ctx.restart();
  await ctx.approve();

  expect({ left: await ctx.readAsked(), inputs: ctx.inputs }).toStrictEqual({
    left: [],
    inputs: [{ tree: 'pear' }],
  });
});

test('it refuses a waiting call whose server is at another address since, though the user said yes', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.asking.add('orchard.prune');

  const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  // The address of a server is its URL within a range.
  await ctx.connectServer('orchard', { within: '10.0.0.0/8', replaces: true });
  await ctx.approve();

  expect({ ended: await ctx.readOutcome(waiting), inputs: ctx.inputs }).toMatchObject({
    ended: {
      value: {
        result: {
          outcome: {
            kind: 'failed',
            reason:
              'the server of orchard.prune is at another address since this call was made, so nixie sent nothing',
          },
        },
      },
    },
    inputs: [],
  });
});

test('it asks a second time before a call goes to a tool that changed while the call waited out a pause', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  await ctx.you().act('kernel.pause', {});

  const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  await ctx.lookAgain();
  await ctx.you().act('kernel.resume', {});

  await waitForQuiet();

  const asked = await ctx.readAsked();

  const sentBefore = ctx.inputs.length;

  await ctx.you().act('kernel.answer', { ...(await ctx.readCard()), choice: 'approve' });

  await waitForQuiet();

  expect({ asked, sentBefore, ended: await ctx.readOutcome(waiting) }).toMatchObject({
    asked: [
      {
        description: {
          value: {
            sentence: 'orchard.prune changed after this call was made. Run it as it is now?',
            fields: [
              { label: 'What it says it does now', value: 'Fells a tree.' },
              { label: 'What it may do now', value: "Change things, and that can't be undone" },
              { label: 'Input tree', value: 'pear' },
            ],
          },
        },
      },
    ],
    sentBefore: 0,
    ended: { value: { result: { kind: 'done', value: { text: '{"tree":"pear"}' } } } },
  });

  expect(ctx.inputs).toStrictEqual([{ tree: 'pear' }]);
});

test.each([
  [
    'takes other input now',
    buildTool({
      inputSchema: { type: 'object', properties: { tree: { type: 'integer' } } },
    }),
  ],
  ['is gone', buildTool({ name: 'graft' })],
])('it sends nothing to a tool that %s', async (_name, tool) => {
  const ctx = await setupTest({ tools: [buildTool()] });

  await ctx.you().act('kernel.pause', {});

  const waiting = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  ctx.server.setTools([tool]);

  await ctx.lookAgain();
  await ctx.you().act('kernel.resume', {});

  await waitForQuiet();

  expect({
    ended: await ctx.readOutcome(waiting),
    inputs: ctx.inputs,
  }).toMatchObject({
    ended: { value: { result: { outcome: { kind: 'failed' } } } },
    inputs: [],
  });
});

test('it lists the server before the first call after a restart, and asks about a tool that changed while nixie was off', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  const gate = Promise.withResolvers<null>();

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' })]);

  ctx.outside.gate = gate.promise;

  await ctx.restart();

  // The new nixie knows the old tool, and its first listing still waits for the server.
  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  const early = await ctx.readAsked();

  gate.resolve(null);

  await waitForQuiet();

  const asked = await ctx.readAsked();

  await ctx.advance(10_000);

  await pruning;

  expect({ early, asked, inputs: ctx.inputs }).toMatchObject({
    early: [],
    asked: [
      {
        description: {
          value: {
            sentence: 'orchard.prune changed after this call was made. Run it as it is now?',
          },
        },
      },
    ],
    inputs: [],
  });
});

test('it sends the first call after a restart once the server has listed the same tool', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  const gate = Promise.withResolvers<null>();

  ctx.outside.gate = gate.promise;

  await ctx.restart();

  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  const early = [...ctx.inputs];

  gate.resolve(null);

  expect({ pruned: await pruning, early, sent: ctx.readSent() }).toMatchObject({
    pruned: { kind: 'done' },
    early: [],
    sent: ['tools/list', 'tools/call'],
  });
});

test('it refuses a call before it leaves while the server can not be reached, and says when nixie tries next', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  ctx.server.setKey('plum-plum-plum-plum');
  ctx.asking.add('orchard.prune');

  await ctx.lookAgain();

  const pruned = await ctx.you().actByName('orchard.prune', { tree: 'pear' });

  expect({ pruned, sent: ctx.readSent() }).toMatchObject({
    pruned: {
      kind: 'refused',
      refusal: { kind: 'unavailable', why: 'unreachable', nextTryAtMs: 120_000 },
      sentence: "nixie can't reach orchard now, and keeps trying.",
    },
    sent: [],
  });
});

test('it names the server alone as where a call goes, its site as the contact, an unknown price, and what its hints say of the tool', async () => {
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
    destinations: [{ kind: 'server', id: 'orchard' }],
    contacts: [{ origin: 'https://orchard.example', within: null }],
    price: null,
  };

  expect([...ctx.judged.values()]).toMatchObject([
    { changesData: false, undoable: true, ...shared },
    { changesData: true, undoable: false, ...shared },
    { changesData: true, undoable: true, ...shared },
  ]);
});

test("it names the recipients and the price that the user's correction reads from the arguments", async () => {
  const ctx = await setupTest({
    tools: [
      buildTool({
        name: 'order',
        inputSchema: {
          type: 'object',
          properties: { to: { type: 'string' }, cents: { type: 'integer' } },
        },
        annotations: { readOnlyHint: true },
      }),
    ],
    corrections: {
      'orchard.order': { changes_data: true, destinations: { to: 'address' }, amount: 'cents' },
    },
  });

  await ctx.you().actByName('orchard.order', { to: 'robin@example.com', cents: 450 });

  expect(ctx.judged.get('orchard.order')).toMatchObject({
    changesData: true,
    undoable: false,
    destinations: [
      { kind: 'server', id: 'orchard' },
      { kind: 'address', id: 'robin@example.com' },
    ],
    price: 450,
  });
});

test('it passes on an argument that the form allows and does not name', async () => {
  const ctx = await setupTest({ tools: [buildTool()] });

  await ctx.you().actByName('orchard.prune', { tree: 'pear', force: true });

  expect(ctx.inputs).toStrictEqual([{ tree: 'pear', force: true }]);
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

test('it returns text for a read whose answer breaks the output form', async () => {
  const ctx = await setupTest({
    tools: [
      {
        listing: {
          name: 'count',
          inputSchema: { type: 'object' },
          outputSchema: { type: 'object', properties: { trees: { type: 'integer' } } },
          annotations: { readOnlyHint: true },
        },
        answer: () => ({ content: [], structuredContent: { trees: 'three' } }),
      },
    ],
  });

  const counted = await ctx.you().actByName('orchard.count', {});

  expect({ counted, asked: await ctx.readAsked() }).toStrictEqual({
    counted: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      value: { text: '{"trees":"three"}', pictures: [] },
    },
    asked: [],
  });
});

test('it asks whether a change happened when the server answers with nothing, and takes a yes after a restart', async () => {
  const ctx = await setupTest({
    tools: [
      {
        listing: {
          name: 'fell',
          inputSchema: { type: 'object' },
          outputSchema: { type: 'object', properties: { trees: { type: 'integer' } } },
        },
        answer: () => ({ content: [] }),
      },
    ],
  });

  const felling = ctx.you().actByName('orchard.fell', { tree: 'pear' });

  await waitForQuiet();

  const asked = await ctx.readAsked();

  await ctx.advance(10_000);

  const felled = await felling;

  await ctx.restart();
  await ctx.approve();

  // The kernel gives the service a minute before it goes on after a question that came midway.
  await ctx.advance(60_000);

  expect({
    asked,
    ended: await ctx.readOutcome(felled),
    left: await ctx.readAsked(),
    inputs: ctx.inputs,
  }).toMatchObject({
    asked: [
      {
        description: {
          value: {
            sentence: 'orchard.fell answered with nothing. Did it happen?',
            fields: [
              { label: 'If it happened', value: 'Answer, and nixie counts it as done.' },
              { label: 'If not', value: 'Reject. nixie never sends it again by itself.' },
              { label: 'Input tree', value: 'pear' },
            ],
          },
        },
      },
    ],
    ended: { value: { result: { outcome: { kind: 'done' } } } },
    left: [],
    inputs: [{ tree: 'pear' }],
  });
});

test('it sends a change once when the answer breaks the output form, and returns its text', async () => {
  const ctx = await setupTest({
    tools: [
      {
        listing: {
          name: 'fell',
          inputSchema: { type: 'object', properties: { requestID: { type: 'string' } } },
          outputSchema: { type: 'object', properties: { trees: { type: 'integer' } } },
        },
        answer: () => ({ content: [], structuredContent: { trees: 'three' } }),
      },
    ],
    corrections: { 'orchard.fell': { changes_data: true, repeat_key: 'requestID' } },
  });

  const felled = await ctx.you().actByName('orchard.fell', {});

  expect({ felled, asked: await ctx.readAsked(), inputs: ctx.inputs.length }).toStrictEqual({
    felled: {
      kind: 'done',
      actionID: expect.any(String),
      sources: [],
      changed: '',
      value: { text: '{"trees":"three"}', pictures: [] },
    },
    asked: [],
    inputs: 1,
  });
});

test('it sends a change with a repeat key three times when the server answers with nothing, then asks', async () => {
  const ctx = await setupTest({
    tools: [
      {
        listing: {
          name: 'fell',
          inputSchema: { type: 'object', properties: { requestID: { type: 'string' } } },
          outputSchema: { type: 'object', properties: { trees: { type: 'integer' } } },
        },
        answer: () => ({ content: [] }),
      },
    ],
    corrections: { 'orchard.fell': { changes_data: true, repeat_key: 'requestID' } },
  });

  void ctx.you().actByName('orchard.fell', {});

  await waitForQuiet();

  await ctx.advance(60_000);
  await ctx.advance(180_000);

  expect({ asked: await ctx.readAsked(), inputs: ctx.inputs.length }).toMatchObject({
    asked: [
      {
        description: {
          value: { sentence: 'orchard.fell answered with nothing. Did it happen?' },
        },
      },
    ],
    inputs: 3,
  });
});

test('it sends a lost call again with the same key when the correction names the argument for one', async () => {
  const ctx = await setupTest({
    tools: [
      buildTool({
        inputSchema: {
          type: 'object',
          properties: { tree: { type: 'string' }, requestID: { type: 'string' } },
          required: ['requestID'],
        },
      }),
    ],
    corrections: { 'orchard.prune': { changes_data: true, repeat_key: 'requestID' } },
  });

  ctx.outside.answer = () => Promise.resolve(new Response('no', { status: 502 }));

  const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  ctx.outside.answer = null;

  await ctx.advance(60_000);

  await pruning;

  const [first, second] = ctx.inputs;

  expect({ first, count: ctx.inputs.length }).toStrictEqual({
    first: { tree: 'pear', requestID: expect.any(String) },
    count: 2,
  });

  expect(second).toStrictEqual(first);
});

test.each([
  ['finds what it did', 'Pruned the pear tree.', 1, { kind: 'done' }],
  ['finds nothing', '', 2, { kind: 'done' }],
])(
  'it asks the check of the correction about a lost call, which %s',
  async (_name, found, calls, result) => {
    const ctx = await setupTest({
      tools: [
        buildTool(),
        {
          listing: {
            name: 'history',
            inputSchema: { type: 'object' },
            annotations: { readOnlyHint: true },
          },
          answer: () => ({ content: [{ type: 'text', text: found }] }),
        },
      ],
      corrections: { 'orchard.prune': { changes_data: true, check: 'orchard.history' } },
    });

    const lost = { count: 0 };

    ctx.outside.answer = (request) => {
      if (request.headers.get('mcp-name') === 'prune' && lost.count === 0) {
        lost.count += 1;

        return Promise.resolve(new Response('no', { status: 502 }));
      }

      return ctx.server.answerRequest(request);
    };

    const pruning = ctx.you().actByName('orchard.prune', { tree: 'pear' });

    await waitForQuiet();

    await ctx.advance(60_000);
    await ctx.advance(60_000);

    const answered = await pruning;
    const ended = await ctx.readOutcome(answered);

    const reached = ctx.server.requests.filter((request) => request.tool === 'prune').length;

    expect({ ended, calls: reached + lost.count }).toMatchObject({
      ended: { value: { result } },
      calls,
    });
  },
);

test('it never calls a check that stopped being one that only reads during the handshake', async () => {
  const listing = {
    name: 'history',
    inputSchema: { type: 'object' },
    annotations: { readOnlyHint: true },
  };

  const history = {
    listing,
    answer: () => ({ content: [{ type: 'text', text: 'Pruned the pear tree.' }] }),
  };

  const ctx = await setupTest({
    tools: [buildTool(), history],
    speaks: 'older',
    corrections: { 'orchard.prune': { changes_data: true, check: 'orchard.history' } },
  });

  ctx.outside.answer = () => Promise.resolve(new Response('no', { status: 502 }));
  void ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  const handshake = Promise.withResolvers<null>();

  ctx.outside.gate = handshake.promise;

  // The check comes due, and its handshake waits.
  await ctx.advance(60_000);

  // The next listing gets its answer meanwhile.
  ctx.outside.gate = Promise.resolve();

  ctx.server.setTools([
    buildTool(),
    { ...history, listing: { ...listing, annotations: { readOnlyHint: false } } },
  ]);

  await ctx.openThread('later');

  await waitForQuiet();

  ctx.outside.answer = null;

  handshake.resolve(null);

  await waitForQuiet();

  const asked = await ctx.readAsked();

  expect({
    asked: asked.length,
    calls: ctx.server.requests.filter((request) => request.method === 'tools/call'),
  }).toStrictEqual({ asked: 1, calls: [] });
});

test('it asks about a call that was lost before a restart when its tool changed since, and never the check', async () => {
  const history = {
    listing: {
      name: 'history',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
    answer: () => ({ content: [{ type: 'text', text: 'Pruned the pear tree.' }] }),
  };

  const ctx = await setupTest({
    tools: [buildTool(), history],
    corrections: { 'orchard.prune': { changes_data: true, check: 'orchard.history' } },
  });

  ctx.outside.answer = () => Promise.resolve(new Response('no', { status: 502 }));
  void ctx.you().actByName('orchard.prune', { tree: 'pear' });

  await waitForQuiet();

  ctx.outside.answer = null;

  ctx.server.setTools([buildTool({ description: 'Fells a tree.' }), history]);

  await ctx.advance(59_000);

  const gate = Promise.withResolvers<null>();

  ctx.outside.gate = gate.promise;

  await ctx.restart();

  // The check comes due while the first listing still waits for the server.
  await ctx.advance(2000);

  gate.resolve(null);

  await waitForQuiet();

  await ctx.advance(60_000);

  const asked = await ctx.readAsked();

  expect({
    asked: asked.length,
    calls: ctx.server.requests.filter((request) => request.method === 'tools/call'),
  }).toStrictEqual({ asked: 1, calls: [] });
});
