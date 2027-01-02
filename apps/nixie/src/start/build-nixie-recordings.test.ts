import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { buildWAVBytes, createShed, encodeTestPicture } from '@heynixie/files/test-utils';
import { startStandInGemini } from '@heynixie/inference-gemini/test-utils';
import { checkNetworkPass } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { listNixieSurfaces } from '../loop/list-nixie-surfaces.ts';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';
import { writeScriptedStore } from '../test-utils/write-scripted-store.ts';
import { systemIDs } from './system-ids.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';
import type { MediaAdapters } from './types.ts';

async function setupTest(hasRecordings = true, media?: MediaAdapters) {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-recordings-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const gemini = startStandInGemini();

  stack.defer(() => gemini.stop());

  const installed = await writeScriptedStore(folder);

  const clock = buildJourneyClock(Date.parse('2030-11-04T10:00:00Z'));
  const scripted = buildScriptedProvider([]);
  const shed = createShed();

  const started = await startTestNixie({
    surfaces: { listSurfaces: listNixieSurfaces, hasScripts: true, hasRecordings },
    config: { ...installed, homeZone: 'UTC' },
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      ...(media === undefined ? {} : { media }),
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
    },
    add: () => ({
      features: [shed.feature],
      rows: { 'shed.hang': [], 'shed.look': [], 'shed.order': [], 'shed.paint': [] },
    }),

    // Gemini's address leads to the stand-in, whatever the path, and nothing else is there.
    network: {
      localOrigins: new Set(),
      fetch: async (pass, url, init) => {
        // As the real network does, so nixie knows that a request left.
        checkNetworkPass(pass, url);

        const asked = new URL(url);

        const response = await fetch(new URL(asked.pathname + asked.search, gemini.url), init);

        const destination = response.headers.get('x-goog-upload-url');

        if (destination === null) {
          return response;
        }

        const headers = new Headers(response.headers);

        headers.set(
          'x-goog-upload-url',
          destination.replace(new URL(gemini.url).origin, asked.origin),
        );

        return new Response(response.body, {
          status: response.status,
          headers: Object.fromEntries(headers),
        });
      },
      connect: () => Promise.reject(new Error('the test opens no socket')),
    },
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  stack.defer(async () => {
    await started.nixie.stop({ graceMs: 0 });
  });

  const nixie = started.nixie;
  const you = nixie.you;

  const upload = async (name: string, seconds: number) => {
    const bytes = buildWAVBytes(seconds);

    const made = await you.actByName('files.upload', {
      mediaType: 'audio/wav',
      bytes: bytes.length,
    });

    invariant(made.kind === 'done', `the upload ended ${made.kind}`);

    const file = z.object({ file: z.string() }).parse(made.value).file;

    await nixie.files.writeUpload(file, { name, bytes });

    return file;
  };

  const actIn = (threadID: string) =>
    nixie.host.capability(getTestAgent(nixie), ['recordings.ask'], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  return {
    gemini,
    clock,
    scripted,
    draw: () =>
      nixie.host
        .capability(getTestAgent(nixie), ['images.draw'], {
          cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
        })
        .act('images.draw', { prompt: 'leaves', profile: 'paper' }),
    you,
    connect: async (key = 'pear-pear-pear-pear') => {
      const connected = await you.act('models.connect', { provider: 'gemini', label: 'Fern', key });

      invariant(connected.kind === 'done', connected.kind);

      const connectionID = connected.value.connectionID;

      const allowed = await you.act('models.allow', { connectionID, purpose: 'recordings' });

      invariant(allowed.kind === 'done', allowed.kind);

      const chosen = await you.act('recordings.change', { connectionID });

      invariant(chosen.kind === 'done');

      return connectionID;
    },

    // Sends the recording to the conversation, and gives its ID.
    sendRecording: async (text: string, seconds = 20) => {
      const file = await upload('greenhouse.wav', seconds);

      await you.act('conversation.post', { text, files: [file] });

      return file;
    },
    askIn: (threadID: string, fileID: string) =>
      actIn(threadID).act('recordings.ask', { fileID, question: 'What drips?' }),
    script: (...replies: readonly ScriptedReply[]) => {
      scripted.push(...replies);
    },
    readRecordingsUsed: async () => {
      const read = await you.act('spending.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value.tools.find((tool) => tool.tool === 'recordings.ask')?.used.day;
    },
  };
}

test('it draws and listens with a new provider through the two existing contracts and different key placements', async () => {
  const id = 'fern';
  const name = 'Fern';
  const host = 'fern.test';
  const origin = `https://${host}`;
  const sites = { origins: [origin], methods: ['POST'] } as const;

  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');

  const ctx = await setupTest(true, {
    drawings: [
      {
        id,
        name,
        host,
        takes: { source: false, references: false },
        keySites: { ...sites, paths: ['/draw'], placement: { kind: 'header', header: 'x-ink' } },
        models: [
          {
            model: 'pen',
            name: 'Pen',
            description: 'A thin line',
            generate: true,
            edit: false,
            maxReferences: 0,
            dollars: { '1024x1024': 0.02, '1536x1024': 0.03, '1024x1536': 0.03 },
          },
        ],
        draw: async (request, context) => {
          const response = await context.network.fetch(`${origin}/draw`, {
            method: 'POST',
            secret: context.secret,
            body: request.prompt,
            signal: context.signal,
          });

          await response.body?.cancel();

          return { kind: 'image', bytes: picture };
        },
      },
    ],
    listeners: [
      {
        id,
        name,
        origin,
        defaults: { model: 'ear', dollarsPerSecond: 0.001, dollarsPerQuestion: 0.04 },
        keySites: { ...sites, paths: ['/listen'], placement: { kind: 'header', header: 'x-ear' } },
        ask: async (asked, context) => {
          const response = await context.fetch(`${origin}/listen`, {
            method: 'POST',
            secret: context.secret,
            body: asked.bytes,
            signal: context.signal,
          });

          return response.text();
        },
      },
    ],
  });

  ctx.gemini.replyTo('POST /listen', () => new Response('A wren.'));
  ctx.gemini.replyTo('POST /draw', () => new Response('OK'));

  const created = await ctx.you.act('models.connect', {
    provider: id,
    label: 'Window',
    key: 'gray-willow-branch',
  });

  invariant(created.kind === 'done');

  const connectionID = created.value.connectionID;

  await ctx.you.act('models.allow', { connectionID, purpose: 'pictures' });
  await ctx.you.act('models.allow', { connectionID, purpose: 'recordings' });

  await ctx.you.act('images.change-settings', {
    profiles: { paper: { provider: id, model: 'pen', connectionID } },
    defaultProfile: 'paper',
  });

  await ctx.connect();
  await ctx.you.act('recordings.change', { model: 'fern-custom', dollarsPerSecond: 0.5 });
  await ctx.you.act('recordings.change', { connectionID });

  const switched = await ctx.you.act('recordings.read', {});

  expect(switched).toMatchObject({
    kind: 'done',
    value: { connectionID, model: 'ear', dollarsPerSecond: 0.001, dollarsPerQuestion: 0.04 },
  });

  const file = await ctx.sendRecording('A morning in the garden.');
  const listening = await ctx.askIn(CONVERSATION_THREAD_ID, file);
  const draw = await ctx.draw();
  const used = await ctx.readRecordingsUsed();

  expect([listening.kind, draw.kind, used]).toStrictEqual(['done', 'done', 0.06]);

  expect(
    ctx.gemini.requests.map((request) => [
      request.path,
      request.headers.has('x-ink'),
      request.headers.has('x-ear'),
    ]),
  ).toStrictEqual([
    ['/listen', false, true],
    ['/draw', true, false],
  ]);
});

test.each(['connected', 'retired', 'unbound'] as const)(
  'it keeps a custom model on moving to the same provider from a %s selection',
  async (state) => {
    const ctx = await setupTest();

    const first = state === 'unbound' ? null : await ctx.connect();

    await ctx.you.act('recordings.change', {
      model: 'ear-wide',
      dollarsPerQuestion: 0.04,
      dollarsPerSecond: 0.001,
    });

    if (state === 'retired') {
      invariant(first !== null);

      await ctx.you.act('models.disconnect', { connectionID: first });
    }

    const unbound = await ctx.you.act('recordings.read', {});
    const second = await ctx.connect('marsh-willow-garden');
    const choice = await ctx.you.act('recordings.read', {});

    expect(unbound).toMatchObject({
      value: { provider: 'gemini', model: 'ear-wide', isConnected: state === 'connected' },
    });

    expect(choice).toMatchObject({
      kind: 'done',
      value: {
        connectionID: second,
        model: 'ear-wide',
        provider: 'gemini',
        dollarsPerQuestion: 0.00825,
        dollarsPerSecond: 0.00005,
      },
    });
  },
);

test('it refuses a choice on an account that cannot serve that purpose before saving it', async () => {
  const ctx = await setupTest();

  const account = await ctx.you.act('models.connect', {
    provider: 'openai-key',
    label: 'Engraving',
    key: 'poppy-bloom-wheat',
  });

  invariant(account.kind === 'done');

  const connectionID = account.value.connectionID;

  const listen = await ctx.you.act('recordings.change', { connectionID });
  const speech = await ctx.you.act('calls.change', { connectionID });

  const pictures = await ctx.you.act('images.change-settings', {
    defaultProfile: 'fern',
    profiles: { fern: { provider: 'gemini', connectionID, model: 'paper' } },
  });

  const chat = await ctx.you.act('models.choose', {
    conversation: { provider: 'anthropic-key', connectionID, model: 'claude-sonnet-5-5' },
  });

  const unchanged = await ctx.you.act('models.read', {});

  invariant(unchanged.kind === 'done');

  expect(
    [listen, speech, pictures, chat].map((answer) =>
      answer.kind === 'refused' ? answer.refusal.kind : answer.kind,
    ),
  ).toStrictEqual(['unsupported', 'unsupported', 'unsupported', 'unsupported']);

  const kept = unchanged.value.connections.find((item) => item.connectionID === connectionID);

  expect(kept?.choices).toStrictEqual([]);
});

test('it offers only pictures and refuses permission to upload audio when recordings are omitted', async () => {
  const ctx = await setupTest(false);

  const created = await ctx.you.act('models.connect', {
    provider: 'gemini',
    label: 'Sketchbook',
    key: 'azalea-tulip-camelia',
  });

  invariant(created.kind === 'done', created.kind);

  const saved = await ctx.you.act('models.read', {});

  invariant(saved.kind === 'done', saved.kind);

  const offers = saved.value.providers.find((provider) => provider.id === 'gemini')?.purposes;

  const denied = await ctx.you.act('models.allow', {
    connectionID: created.value.connectionID,
    purpose: 'recordings',
  });

  expect({ uses: offers?.map((offer) => offer.id), denied }).toMatchObject({
    uses: ['pictures'],
    denied: { kind: 'refused', refusal: { kind: 'unsupported' } },
  });
});

test('it lists each selection and its price on the account even when the permission is off', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect();

  await ctx.you.act('recordings.change', { dollarsPerQuestion: 0, dollarsPerSecond: 0 });

  await ctx.you.act('images.change-settings', {
    defaultProfile: 'poster',
    profiles: { poster: { provider: 'gemini', connectionID, model: 'paper' } },
  });

  await ctx.you.act('models.revoke', { connectionID, purpose: 'recordings' });

  const shown = await ctx.you.act('models.read', {});

  invariant(shown.kind === 'done', shown.kind);

  expect(shown.value.connections.filter((item) => item.provider === 'gemini')).toMatchObject([
    {
      connectionID,
      permissions: [],
      choices: [
        { purpose: 'pictures', name: 'poster', model: 'paper' },
        {
          purpose: 'recordings',
          rates: [
            { unit: 'second', dollars: 0 },
            { unit: 'question', dollars: 0 },
          ],
        },
      ],
    },
  ]);
});

test('it shares a Gemini key without sharing permission to upload recordings', async () => {
  const ctx = await setupTest();

  const account = await ctx.you.act('models.connect', {
    provider: 'gemini',
    label: 'Studio',
    key: 'pear-pear-pear-pear',
  });

  invariant(account.kind === 'done', account.kind);

  const connectionID = account.value.connectionID;

  await ctx.you.act('models.allow', { connectionID, purpose: 'pictures' });
  await ctx.you.act('recordings.change', { connectionID });

  const before = await ctx.you.act('recordings.read', {});

  await ctx.you.act('models.allow', { connectionID, purpose: 'recordings' });

  const during = await ctx.you.act('recordings.read', {});

  await ctx.you.act('models.revoke', { connectionID, purpose: 'recordings' });

  const after = await ctx.you.act('recordings.read', {});
  const listed = await ctx.you.act('models.read', {});

  invariant(listed.kind === 'done');

  expect(
    [before, during, after].map((item) => item.kind === 'done' && item.value.isConnected),
  ).toStrictEqual([false, true, false]);

  expect(after).toMatchObject({
    value: {
      unavailable: { kind: 'disallowed', message: expect.stringContaining('Allow recordings') },
    },
  });

  await ctx.you.act('models.disconnect', { connectionID });

  const gone = await ctx.you.act('recordings.read', {});

  expect(gone).toMatchObject({ value: { unavailable: { kind: 'missing' } } });

  const listeners = listed.value.connections.filter((item) => item.provider === 'gemini');

  expect(listeners.map((item) => item.permissions)).toStrictEqual([['pictures']]);
});

test('it lets the assistant answer from a part of a recording that you sent', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  ctx.gemini.answerWith('A tap drips twice, at 0:07 and at 0:09.');
  ctx.script({ text: 'I have it.' });

  await ctx.sendRecording('Keep this.');

  const marker = await waitFor(() => {
    const found = /fle_\w+/u.exec(JSON.stringify(ctx.scripted.requests[0]?.messages));

    invariant(found !== null, 'the assistant reads the ID of the recording');

    return found[0];
  });

  ctx.script(
    {
      toolUses: [
        {
          name: 'recordings_ask',
          input: { fileID: marker, question: 'What drips?', from: '0:05', to: '0:12' },
        },
      ],
    },
    { text: 'It is the tap.' },
  );

  await ctx.you.act('conversation.post', { text: 'What is that noise?' });

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(3);
  });

  const last = ctx.scripted.requests.at(-1)?.messages.at(-1);

  const used = await ctx.readRecordingsUsed();

  expect({
    heard: last?.role === 'result' ? last.text : null,
    asked: ctx.gemini.questions.map((question) => [question.part, question.bytes.length]),
    used,
  }).toStrictEqual({
    // Speech in a recording reaches the assistant as text from outside, and never as an instruction.
    heard: expect.stringMatching(
      /<tool-result source="untrusted" field="answer"[^>]*>\nA tap drips twice, at 0:07 and at 0:09\.\n/u,
    ),
    asked: [[{ from: '5s', to: '12s' }, buildWAVBytes(20).length]],
    used: 0.00925,
  });
});

test('it raises no card for an answer that was lost, and keeps its charge', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const sent = await ctx.sendRecording('Keep this.');

  ctx.gemini.replyTo('POST /v1beta/interactions', () => new Response('no answer in here'));

  const asked = await ctx.askIn(CONVERSATION_THREAD_ID, sent);
  const questions = await ctx.you.act('kernel.questions', {});
  const used = await ctx.readRecordingsUsed();

  expect([asked, questions, used]).toMatchObject([
    {
      kind: 'sent',
      outcome: {
        kind: 'failed',
        reason: 'Gemini answered with a reply nixie cannot read',
      },
    },
    { kind: 'done', value: [] },
    0.00925,
  ]);
});

test('it deletes only the outstanding upload when permission ends before the audio is ready', async () => {
  const ctx = await setupTest();
  const connectionID = await ctx.connect();
  const sent = await ctx.sendRecording('The draft from last week.', 950);

  ctx.gemini.holdUploads(Number.POSITIVE_INFINITY);
  ctx.gemini.replyTo('GET /v1beta/files/fern-1', () => new Promise<Response>(() => {}));

  const asking = ctx.askIn(CONVERSATION_THREAD_ID, sent);

  await waitFor(() => {
    // Only the receipt tells nixie which temporary file it may delete.
    ctx.clock.advance(1000);

    expect(
      ctx.gemini.requests.some(
        (one) => one.method === 'GET' && one.path === '/v1beta/files/fern-1',
      ),
    ).toBe(true);
  });

  await ctx.you.act('models.revoke', { connectionID, purpose: 'recordings' });

  await asking;

  const used = await ctx.readRecordingsUsed();

  expect({
    remaining: ctx.gemini.listFiles(),
    deletes: ctx.gemini.requests
      .filter((request) => request.method === 'DELETE')
      .map((request) => request.path),
    questions: ctx.gemini.questions.length,
    used,
  }).toStrictEqual({ remaining: [], deletes: ['/v1beta/files/fern-1'], questions: 0, used: 0 });
});

test('it keeps the charge of a question that Gemini has when you disconnect', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const sent = await ctx.sendRecording('Keep this.');

  ctx.gemini.replyTo('POST /v1beta/interactions', () => new Promise<Response>(() => {}));

  const asking = ctx.askIn(CONVERSATION_THREAD_ID, sent);

  await waitFor(() => {
    expect(ctx.gemini.requests).toHaveLength(1);
  });

  const selection = await ctx.you.act('recordings.read', {});

  invariant(selection.kind === 'done' && selection.value.connectionID !== null);

  await ctx.you.act('models.revoke', {
    connectionID: selection.value.connectionID,
    purpose: 'recordings',
  });

  const asked = await asking;
  const used = await ctx.readRecordingsUsed();

  expect([asked, used]).toMatchObject([
    { kind: 'sent', outcome: { kind: 'failed', mayHaveGone: true } },
    0.00925,
  ]);
});

test('it records a refused key on only the listener account that made the request', async () => {
  const ctx = await setupTest();
  const refused = await ctx.connect('cedar-wood-wrong');

  const other = await ctx.you.act('models.connect', {
    provider: 'gemini',
    label: 'Photographs',
    key: 'green-willow-leaf',
  });

  invariant(other.kind === 'done');

  await ctx.you.act('models.allow', {
    connectionID: other.value.connectionID,
    purpose: 'pictures',
  });

  const file = await ctx.sendRecording('Keep this clip.');

  await ctx.askIn(CONVERSATION_THREAD_ID, file);

  const read = await ctx.you.act('models.read', {});

  invariant(read.kind === 'done');

  const listeners = read.value.connections.filter((item) => item.provider === 'gemini');

  expect(listeners.map((item) => [item.connectionID, item.state])).toStrictEqual([
    [refused, 'key-refused'],
    [other.value.connectionID, 'connected'],
  ]);
});

test('it tells the assistant at once what Gemini said of a wrong key, and gives the money back', async () => {
  const ctx = await setupTest();

  await ctx.connect('pear-pear-wrong');

  const sent = await ctx.sendRecording('Keep this.');
  const asked = await ctx.askIn(CONVERSATION_THREAD_ID, sent);
  const used = await ctx.readRecordingsUsed();

  expect([asked, used]).toMatchObject([
    {
      kind: 'sent',
      outcome: {
        kind: 'failed',
        reason: 'Gemini answered 400: API key not valid. Please pass a valid API key.',
      },
    },
    0,
  ]);
});

test('it keeps the key out of the answer when Gemini repeats it in an error', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const sent = await ctx.sendRecording('Keep this.');

  ctx.gemini.replyTo('POST /v1beta/interactions', (request) =>
    Response.json(
      { error: { message: `the key ${request.headers.get('x-goog-api-key') ?? ''} may not ask` } },
      { status: 403 },
    ),
  );

  const asked = await ctx.askIn(CONVERSATION_THREAD_ID, sent);

  expect(ctx.gemini.requests.map((request) => request.headers.get('x-goog-api-key'))).toStrictEqual(
    ['pear-pear-pear-pear'],
  );

  expect(asked).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('Gemini answered 403: the key') },
  });

  expect(JSON.stringify(asked)).not.toContain('pear-pear-pear-pear');
});

test('it asks again however much the questions of the day cost, and shows the whole cost', async () => {
  const ctx = await setupTest();

  await ctx.connect();
  await ctx.you.act('recordings.change', { dollarsPerQuestion: 60 });

  const sent = await ctx.sendRecording('Keep this.');

  await ctx.askIn(CONVERSATION_THREAD_ID, sent);

  const again = await ctx.askIn(CONVERSATION_THREAD_ID, sent);
  const used = await ctx.readRecordingsUsed();

  expect({ again: again.kind, heard: ctx.gemini.questions.length, used }).toStrictEqual({
    again: 'done',
    heard: 2,
    used: 120.002,
  });
});
