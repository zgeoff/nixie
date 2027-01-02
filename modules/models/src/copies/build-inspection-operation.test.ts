import { expect, test } from 'bun:test';
import type { AgentService, ReplyReference } from '@heynixie/agent';
import { startGarden } from '@heynixie/agent/test-utils';
import { files } from '@heynixie/files';
import { createOutsideStorage } from '@heynixie/files/test-utils';
import { secrets } from '@heynixie/secrets';
import { buildTestBrowsers } from '@heynixie/secrets/test-utils';
import invariant from 'tiny-invariant';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { INSPECTION_TOOLS } from './constants.ts';
import { createRequestCopies } from './create-request-copies.ts';
import type { ModelInspection } from './types.ts';

async function setupTest(options: { readonly agent?: true; readonly ask?: true } = {}) {
  const outside = createOutsideStorage();
  const savedFiles = createOutsideStorage();
  const access = { turn: true, sources: true, body: true };

  const replyReferences = new Map<string, ReplyReference>();

  const installed: { copies: ReturnType<typeof createModels>['copies'] } = { copies: null };

  const createFeatures = (agent: AgentService) => {
    const models = createModels({
      providers: [buildTestProvider({ id: 'orchard' })],
      copies: createRequestCopies({
        storage: outside.storage,
        startsOn: true,
        days: 7,
        bytes: 1_000_000,
        scrubText: (text) => text.replaceAll('sample-sensitive-value', '[removed]'),
      }),
    });

    installed.copies = models.copies;

    const canInspect = (actorID: string) =>
      actorID === 'owner' || (options.agent === true && actorID === 'assistant');

    const inspection: ModelInspection = {
      requests: agent.requestInspector,
      messageSubjectType: 'garden.message',
      version: '2.0.0',
      resolveReply: (_wired, asker, messageID) => {
        const reference = replyReferences.get(messageID) ?? {
          kind: 'message' as const,
          messageID,
        };

        const picked = canInspect(asker.actor.id) ? { inboxID: 'bed', reference } : null;

        return Promise.resolve(picked);
      },
      readTurnAgent: (_wired, asker, origin) => {
        const reader =
          access.turn && canInspect(asker.actor.id) && origin.inboxID === 'bed'
            ? { name: 'Weather observer' }
            : null;

        return Promise.resolve(reader);
      },
      mayInspectSources: () => Promise.resolve(access.sources),
      mayReadRequest: (_wired, asker, origin) =>
        Promise.resolve(
          access.body &&
            asker.mayUse('models.read-copy', [{ type: 'models.copy', id: origin.requestID }]),
        ),
    };

    return {
      features: [models.withInspection(inspection)],
      services: [
        secrets.create({ browsers: buildTestBrowsers(), alsoKnown: new Set() }),
        files.create({
          storage: savedFiles.storage,
          threadType: 'garden.message',
          uploads: [],
          scrubBytes: (bytes) => bytes,
        }),
      ],
      ...(options.agent === true
        ? {
            operations: [
              INSPECTION_TOOLS.request.operation,
              INSPECTION_TOOLS.reply.operation,
              'models.read-copy',
            ],
            liveToolResults: models.buildInspectionResults(inspection),
          }
        : {}),
    };
  };

  const garden = await startGarden({
    sendsBytes: true,
    ...(options.ask === true ? { asks: [INSPECTION_TOOLS.request.operation] } : {}),
    persona: 'Label weather observations by date.',
    onRequestSent: (sent, transactions) => {
      invariant(installed.copies !== null);

      return installed.copies.keepCopy(sent, transactions);
    },
    buildFeatures: createFeatures,
  });

  return {
    ...garden,
    access,
    replyReferences,
    outside,
    readCopy: (requestID: string) => {
      invariant(installed.copies !== null);

      return installed.copies.readCopyBody(requestID, { read: garden.readPorts });
    },
    readRequests: async () => {
      const records = await garden.readRecords();

      return records.filter((record) => record.kind === 'request-started');
    },
  };
}

test.each(['request', 'reply'] as const)(
  'it puts a saved %s inspection in the current provider request and keeps only its reference',
  async (kind) => {
    const ctx = await setupTest({ agent: true });

    const marker = 'The observatory used an amber lens.';

    ctx.script({ text: 'I recorded the equipment.' });

    await ctx.say(marker);
    await ctx.settle();

    const [original] = await ctx.readRequests();
    const records = await ctx.readRecords();

    const reply = records.find((record) => record.kind === 'message');

    invariant(original !== undefined && reply?.reply !== null && reply?.reply !== undefined);

    const tools = ctx.requests[0]?.tools.map((tool) => tool.name);

    expect(tools).toContain('models_inspect_request');
    expect(tools).toContain('models_inspect_reply');
    expect(tools).not.toContain('models_inspect_request_for_client');

    const input =
      kind === 'request'
        ? { turnID: original.turnID, requestID: original.requestID }
        : { messageID: reply.reply.id };

    ctx.script(
      { toolUses: [{ name: INSPECTION_TOOLS[kind].toolName, input }] },
      { text: 'I could open the input.' },
    );

    await ctx.say('Inspect the previous input.');
    await ctx.settle();

    const continuation = ctx.requests[2]?.messages.find((message) => message.role === 'result');

    expect(continuation).toMatchObject({
      role: 'result',
      name: INSPECTION_TOOLS[kind].toolName,
      text: expect.stringContaining(marker),
      isError: false,
    });

    expect(ctx.sentBodies[2]).toContain(String.raw`source=\"untrusted\"`);

    const entries = await ctx.readOpenedLog();

    const results = entries.filter(
      (entry) =>
        entry.envelope.kind === 'kernel.action-settled' ||
        entry.envelope.kind === 'agent.tool-use-ended',
    );

    expect(JSON.stringify(results)).toContain(original.requestID);
    expect(JSON.stringify(results)).not.toContain(marker);

    ctx.script({ text: 'I kept the readings.' });

    await ctx.say('What else was recorded?');
    await ctx.settle();

    const history = ctx.requests[3]?.messages.find((message) => message.role === 'result');

    invariant(history?.role === 'result');

    expect(history.text).not.toContain(marker);
  },
);

test('it reopens an approved inspection on the same turn after restarting', async () => {
  const ctx = await setupTest({ agent: true, ask: true });

  const marker = 'Use the copper rain gauge.';

  ctx.script({ text: 'The gauge is ready.' });

  await ctx.say(marker);
  await ctx.settle();

  const [original] = await ctx.readRequests();

  invariant(original !== undefined);

  ctx.script({
    toolUses: [
      {
        name: INSPECTION_TOOLS.request.toolName,
        input: { turnID: original.turnID, requestID: original.requestID },
      },
    ],
  });

  await ctx.say('Open that request.');
  await ctx.settle();

  expect(ctx.requests).toHaveLength(2);

  await ctx.restart();

  ctx.script({ text: 'I opened it.' });

  await ctx.approve();
  await ctx.settle();

  const messages = ctx.requests[2]?.messages ?? [];

  const callIndex = messages.findLastIndex(
    (message) =>
      message.role === 'assistant' && message.content.some((block) => block.type === 'tool-use'),
  );

  // The message that says what the action came to joins the turn before the result is kept.
  expect(messages[callIndex + 1]).toMatchObject({
    role: 'result',
    text: expect.stringContaining(marker),
    isError: false,
  });

  const [, asked, continuation] = await ctx.readRequests();

  expect(continuation?.turnID).toBe(asked?.turnID);

  const entries = await ctx.readOpenedLog();

  expect(entries.filter((entry) => entry.envelope.kind === 'kernel.question-raised')).toHaveLength(
    1,
  );
});

test('it hydrates a recorded reference after a crash before the continuation request', async () => {
  const ctx = await setupTest({ agent: true });

  const marker = 'The frost reached the west bench.';

  ctx.script({ text: 'I recorded the frost.' });

  await ctx.say(marker);
  await ctx.settle();

  const [original] = await ctx.readRequests();

  invariant(original !== undefined);

  const kept = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  ctx.hooks.acted = () => {
    ctx.hooks.choosing = () => {
      kept.resolve();

      return release.promise;
    };

    return Promise.resolve();
  };

  ctx.script({
    toolUses: [
      {
        name: INSPECTION_TOOLS.request.toolName,
        input: { turnID: original.turnID, requestID: original.requestID },
      },
    ],
  });

  await ctx.say('Retrieve the earlier input.');

  await kept.promise;

  delete ctx.hooks.choosing;
  delete ctx.hooks.acted;

  try {
    expect(ctx.requests).toHaveLength(2);

    ctx.script({ text: 'I retrieved it.' });

    const restarting = ctx.crashNow();

    release.resolve();

    await restarting;
  } finally {
    release.resolve();
  }

  const result = ctx.requests[2]?.messages.find((message) => message.role === 'result');

  expect(result).toMatchObject({ text: expect.stringContaining(marker), isError: false });

  const records = await ctx.readRecords();

  expect(records.filter((record) => record.kind === 'tool-use-ended')).toHaveLength(1);
});

test.each(['body', 'turn', 'sources'] as const)(
  'it withholds the body when %s access is lost after the action settles',
  async (denied) => {
    const ctx = await setupTest({ agent: true });

    const marker = 'Bring the rain gauge from the veranda.';

    ctx.script({ text: 'The gauge is here.' });

    await ctx.say(marker);
    await ctx.settle();

    const [original] = await ctx.readRequests();

    invariant(original !== undefined);

    ctx.hooks.acted = async () => {
      ctx.access[denied] = false;

      if (denied === 'sources') {
        await ctx.outside.storage.remove(original.requestID);
      }
    };

    ctx.script(
      {
        toolUses: [
          {
            name: INSPECTION_TOOLS.request.toolName,
            input: { turnID: original.turnID, requestID: original.requestID },
          },
        ],
      },
      { text: 'I cannot open the input now.' },
    );

    await ctx.say('Inspect the earlier input.');
    await ctx.settle();

    expect(ctx.requests[2]?.messages.find((message) => message.role === 'result')).toMatchObject({
      text: 'You cannot open the input for this model request.',
      isError: true,
    });

    const records = await ctx.readRecords();

    expect(records).toContainEqual(
      expect.objectContaining({ kind: 'tool-use-ended', outcome: 'done' }),
    );
  },
);

test('it delivers a labelled reconstruction and records a gap when reconstructing that continuation', async () => {
  const ctx = await setupTest({ agent: true });

  const marker = 'A silver reflector covered the seedlings.';

  ctx.script({ text: 'The seedlings are covered.' });

  await ctx.say(marker);
  await ctx.settle();

  const [original] = await ctx.readRequests();

  invariant(original !== undefined);

  await ctx.outside.storage.remove(original.requestID);

  ctx.script(
    {
      toolUses: [
        {
          name: INSPECTION_TOOLS.request.toolName,
          input: { turnID: original.turnID, requestID: original.requestID },
        },
      ],
    },
    { text: 'I read the reconstructed request.' },
  );

  await ctx.say('Recover the previous input.');
  await ctx.settle();

  const result = ctx.requests[2]?.messages.find((message) => message.role === 'result');

  expect(result).toMatchObject({
    text: expect.stringContaining(marker),
    isError: false,
  });

  expect(result?.text).toContain('"source":"reconstructed"');

  const requests = await ctx.readRequests();

  const [continuation] = requests.slice(2);

  invariant(continuation !== undefined);

  await ctx.outside.storage.remove(continuation.requestID);

  const inspected = await ctx.act('models.inspect-request', {
    turnID: continuation.turnID,
    requestID: continuation.requestID,
  });

  expect(inspected).toMatchObject({
    kind: 'done',
    value: {
      source: 'reconstructed',
      gaps: expect.arrayContaining(['live tool result bodies were not recorded']),
    },
  });
});

test('it excludes ungranted inspection tools from discovery and forced calls', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: INSPECTION_TOOLS.reply.toolName, input: { messageID: 'storm-report' } }] },
    { text: 'I cannot open that.' },
  );

  await ctx.say('Find the storm report.');
  await ctx.settle();

  expect(ctx.requests[0]?.tools.map((tool) => tool.name)).not.toContain(
    INSPECTION_TOOLS.reply.toolName,
  );

  expect(ctx.requests[1]?.messages.find((message) => message.role === 'result')).toMatchObject({
    text: expect.stringContaining('You have no tool named models_inspect_reply'),
    isError: true,
  });
});

test('it delivers inspection before compaction and leaves the body out of the summary request', async () => {
  const ctx = await setupTest({ agent: true });

  const marker = 'Let the pebble trays dry indoors.';

  const usage = {
    inputTokens: 180_000,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 10,
  };

  ctx.script({ text: 'The trays are in the shed.' });

  await ctx.say(marker);
  await ctx.settle();

  const [original] = await ctx.readRequests();

  invariant(original !== undefined);

  ctx.script(
    {
      usage,
      toolUses: [
        {
          name: INSPECTION_TOOLS.request.toolName,
          input: { turnID: original.turnID, requestID: original.requestID },
        },
      ],
    },
    { text: 'I opened the request.', usage },
  );

  await ctx.say('Check the input to the previous request.');
  await ctx.settle();

  const result = ctx.requests[2]?.messages.find((message) => message.role === 'result');

  expect(result).toMatchObject({ text: expect.stringContaining(marker), isError: false });

  ctx.script({ text: 'The trays are in the shed.' }, { text: 'I can check on them.' });

  await ctx.say('Can you check on the trays?');
  await ctx.settle();

  const requests = await ctx.readRequests();

  const summaryIndex = requests.findIndex((request) => request.purpose === 'compaction');

  expect(summaryIndex).toBeGreaterThan(2);

  const summaryResult = ctx.requests[summaryIndex]?.messages.find(
    (message) => message.role === 'result',
  );

  invariant(summaryResult?.role === 'result');

  expect(summaryResult.text).not.toContain(marker);
});

test('it opens the complete saved body for an earlier reply and lists both requests in order', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      text: 'I will check the gauge.',
      toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }],
    },
    { text: 'It rained before noon.' },
  );

  ctx.hooks.files.set('gauge-photo', {
    name: 'gauge.png',
    mediaType: 'image/png',
    bytes: new Uint8Array([103, 97, 117, 103, 101]),
  });

  ctx.hooks.attached.set('Check the gauge for sample-sensitive-value.', {
    files: [{ fileID: 'gauge-photo' }],
  });

  await ctx.say('Check the gauge for sample-sensitive-value.');
  await ctx.settle();

  const records = await ctx.readRecords();

  const firstReply = records.find((record) => record.kind === 'message');

  invariant(firstReply?.kind === 'message' && firstReply.reply !== null);

  const [first, second] = await ctx.readRequests();

  invariant(first !== undefined && second !== undefined);

  const inspected = await ctx.act('models.inspect-reply', { messageID: firstReply.reply.id });
  const copy = await ctx.readCopy(first.requestID);
  const entries = await ctx.readOpenedLog();

  invariant(inspected.kind === 'done', JSON.stringify(inspected));
  invariant(copy.kind === 'read', copy.kind);

  const body = new TextDecoder().decode(copy.bytes);

  const logged = entries
    .filter((entry) => entry.envelope.subject.type === 'kernel.action')
    .flatMap((entry) => entry.texts);

  expect({
    inspection: inspected.value,
    sameAsCaptured: body === ctx.sentBodies[0]?.replaceAll('sample-sensitive-value', '[removed]'),
    storedSecret: body.includes('sample-sensitive-value'),
    carriesPhoto: body.includes('"data":"Z2F1Z2U="'),
    carriesTools: body.includes('"tools":[{'),
    loggedBody: logged.some((text) => text.includes(JSON.stringify(body))),
  }).toStrictEqual({
    inspection: {
      source: 'copy',
      turnID: first.turnID,
      requestID: first.requestID,
      agent: 'Weather observer',
      requests: [
        {
          turnID: first.turnID,
          requestID: first.requestID,
          startedAtMs: first.atMs,
          purpose: 'turn',
          outcome: 'answered',
          provider: 'greenhouse',
          model: 'greenhouse-1',
          replyID: firstReply.reply.id,
        },
        {
          turnID: second.turnID,
          requestID: second.requestID,
          startedAtMs: second.atMs,
          purpose: 'turn',
          outcome: 'answered',
          provider: 'greenhouse',
          model: 'greenhouse-1',
          replyID: expect.toBeString(),
        },
      ],
      body,
      gaps: [],
    },
    sameAsCaptured: true,
    storedSecret: false,
    carriesPhoto: true,
    carriesTools: true,
    loggedBody: false,
  });
});

test('it reconstructs the recorded opening after the owner deletes the copy and changes the prompt', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Cold overnight.' });

  await ctx.say('Read the silver barometer.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  await ctx.act('models.keep-copies', { forHours: null, drop: true });
  await ctx.restart({ persona: 'Give temperatures as fractions.' });

  const inspected = await ctx.act('models.inspect-request', {
    turnID: request.turnID,
    requestID: request.requestID,
  });

  invariant(inspected.kind === 'done');

  expect(inspected.value).toMatchObject({
    source: 'reconstructed',
    body: expect.stringContaining('Label weather observations by date.'),
    gaps: ['provider formatting unknown'],
  });

  expect(JSON.stringify(inspected.value)).not.toContain('Give temperatures as fractions.');
  expect(JSON.stringify(inspected.value)).not.toContain('Cold overnight.');
});

test('it follows a delivered post to the recorded request of the originating inbox', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'The east station reports sleet.' });

  await ctx.say('Read the report from the east station.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  ctx.replyReferences.set('delivered-report', {
    kind: 'request',
    turnID: request.turnID,
    requestID: request.requestID,
  });

  const inspected = await ctx.act('models.inspect-reply', { messageID: 'delivered-report' });

  expect(inspected).toMatchObject({
    kind: 'done',
    value: { source: 'copy', requestID: request.requestID, body: ctx.sentBodies[0] },
  });
});

test('it refuses an unrelated turn ID even when the request is saved', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'It was dry at noon.' });

  await ctx.say('Check the twelve o’clock reading.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  const inspected = await ctx.act('models.inspect-request', {
    turnID: 'another-turn',
    requestID: request.requestID,
  });

  expect(inspected).toMatchObject({ kind: 'refused', refusal: { kind: 'unavailable' } });
});

test('it marks a damaged copy and reconstructs from the transcript after a narrow forget', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'A reading from the west station.' });

  const source = await ctx.say('The gauge was read behind the north shed.');

  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  await ctx.forget(source);
  await ctx.outside.storage.write(request.requestID, new Uint8Array([0, 5, 12]));

  const inspected = await ctx.act('models.inspect-request', {
    turnID: request.turnID,
    requestID: request.requestID,
  });

  invariant(inspected.kind === 'done');

  expect(inspected.value).toMatchObject({
    source: 'reconstructed',
    gaps: ['Saved copy unreadable', 'provider formatting unknown'],
    body: expect.stringContaining('behind the north shed'),
  });
});

test('it refuses the saved download and inspection when the original turn is denied', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Clear by morning.' });

  await ctx.say('Check the valley forecast.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  ctx.access.turn = false;

  const results = await Promise.all([
    ctx.act('models.read-copy', { requestID: request.requestID }),
    ctx.act('models.inspect-request', { turnID: request.turnID, requestID: request.requestID }),
  ]);

  expect(results).toMatchObject([
    { kind: 'refused', refusal: { kind: 'no-copy' } },
    { kind: 'refused', refusal: { kind: 'unavailable' } },
  ]);
});

test('it refuses to stage a JSON export when the model cannot read the original turn', async () => {
  const ctx = await setupTest({ agent: true });

  ctx.script({ text: 'Clouds will lift.' });

  await ctx.say('Check the weather above the quarry.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  ctx.access.turn = false;

  ctx.script(
    { toolUses: [{ name: 'models_read_copy', input: { requestID: request.requestID } }] },
    { text: 'I cannot open that request.' },
  );

  await ctx.say('Export the previous model request.');
  await ctx.settle();

  const result = ctx.requests[2]?.messages.find((message) => message.role === 'result');

  expect(result).toMatchObject({ name: 'models_read_copy', isError: true });

  const kept = await ctx.readCopy(request.requestID);

  expect(kept).toMatchObject({ kind: 'read' });
});

test('it refuses reconstruction when the caller cannot read the original sources', async () => {
  const ctx = await setupTest();

  await ctx.act('models.keep-copies', { forHours: null });

  ctx.script({ text: 'There was frost.' });

  await ctx.say('Check the evening temperature.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  ctx.access.sources = false;

  const inspected = await ctx.act('models.inspect-request', {
    turnID: request.turnID,
    requestID: request.requestID,
  });

  expect(inspected).toMatchObject({ kind: 'refused', refusal: { kind: 'unavailable' } });
});

test('it requires request-body capability even when the reader can read the originating turn', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'The thermometer is rising.' });

  await ctx.say('Are we due for hail?');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  const inspected = await ctx.act(
    'models.inspect-request',
    { turnID: request.turnID, requestID: request.requestID },
    ['models.inspect-request'],
  );

  expect(inspected).toMatchObject({ kind: 'refused', refusal: { kind: 'unavailable' } });
});

test('it applies the original request-body rule to a reply lookup', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Dense fog near the river.' });

  await ctx.say('How far can you see from the pier?');
  await ctx.settle();

  const records = await ctx.readRecords();

  const reply = records.find((record) => record.kind === 'message');

  invariant(reply?.kind === 'message' && reply.reply !== null);

  ctx.access.body = false;

  const inspected = await ctx.act('models.inspect-reply', { messageID: reply.reply.id });

  expect(inspected).toMatchObject({ kind: 'refused', refusal: { kind: 'unavailable' } });
});

test.each([
  { answer: { toolUses: [{ name: 'turn_end_silently', input: {} }] }, outcome: 'answered' },
  {
    answer: { fail: { error: 'invalid_request' as const, detail: 'body rejected' } },
    outcome: 'failed',
  },
])('it opens a request with outcome $outcome and no published reply', async (scenario) => {
  const ctx = await setupTest();

  ctx.script(scenario.answer);

  await ctx.tell('The gauge sent its morning reading.');
  await ctx.settle();

  const [request] = await ctx.readRequests();

  invariant(request !== undefined);

  const inspected = await ctx.act('models.inspect-request', {
    turnID: request.turnID,
    requestID: request.requestID,
  });

  expect(inspected).toMatchObject({
    kind: 'done',
    value: {
      source: 'copy',
      requests: [{ requestID: request.requestID, outcome: scenario.outcome, replyID: null }],
      body: ctx.sentBodies[0],
    },
  });
});

test('it labels a known request unavailable when its recorded opening is missing', async () => {
  const ctx = await setupTest();

  await ctx.appendRecord({
    kind: 'agent.request-started',
    clear: {
      account: null,
      turnID: 'morning',
      requestID: 'forecast',
      purpose: 'turn',
      contextWindow: 200_000,
      choice: { provider: 'orchard', model: 'fern', effort: 'high' },
      selection: {
        files: null,
        openingID: 'missing',
        version: '2.0.0',
        seenSeq: 0,
        recentFromSeq: null,
        pictures: [],
      },
    },
    payload: {},
  });

  const inspected = await ctx.act('models.inspect-request', {
    turnID: 'morning',
    requestID: 'forecast',
  });

  expect(inspected).toMatchObject({
    kind: 'done',
    value: { source: 'unavailable', body: null, gaps: ['Original request details unavailable'] },
  });
});
