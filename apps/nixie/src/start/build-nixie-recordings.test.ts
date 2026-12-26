import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { buildWAVBytes, createShed } from '@heynixie/files/test-utils';
import { checkNetworkPass } from '@heynixie/kernel';
import { startStandInGemini } from '@heynixie/listener-gemini/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { systemIDs } from './system-ids.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-recordings-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const gemini = startStandInGemini();

  stack.defer(() => gemini.stop());

  const installed = await writeInstalledStore(folder);

  const clock = buildJourneyClock(Date.parse('2030-11-04T10:00:00Z'));
  const scripted = buildScriptedProvider([]);
  const shed = createShed();

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC' },
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
    },
    add: () => ({
      features: [shed.feature],
      rows: { 'shed.hang': [], 'shed.look': [], 'shed.order': [], 'shed.paint': [] },
    }),

    // Gemini's address leads to the stand-in, whatever the path, and nothing else is there.
    network: {
      localOrigins: new Set(),
      fetch: (pass, url, init) => {
        // As the real network does, so nixie knows that a request left.
        checkNetworkPass(pass, url);

        const asked = new URL(url);

        return fetch(new URL(asked.pathname + asked.search, gemini.url), init);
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

  const upload = async (name: string) => {
    const bytes = buildWAVBytes(20);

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
    nixie.host.capability(nixie.actors.assistant, ['recordings.ask'], {
      cause: [{ type: 'threads.thread', id: threadID }],
    });

  const createTask = async (name: string) => {
    const created = await you.act('tasks.create', {
      name,
      brief: 'Check a sound.',
      ongoing: true,
      actions: ['recordings_ask'],
      report: 'none',
    });

    invariant(created.kind === 'done', `the task creation ended ${created.kind}`);

    return { name, taskID: created.value.taskID, threadID: `tasks/${created.value.taskID}` };
  };

  return {
    clock,
    gemini,
    scripted,
    you,
    connect: () => you.act('recordings.connect', { key: 'pear-pear-pear-pear' }),
    upload,
    createTask,
    askTask: async (task: Awaited<ReturnType<typeof createTask>>, file: string) => {
      const fileID = await nixie.host.shortIDs.readShortID({ type: 'files.file', id: file });

      invariant(fileID !== null, 'the recording has a short ID');

      const when = (request: ModelRequest) =>
        request.system.includes(`You are "${task.name}", a task`);

      scripted.push(
        {
          when,
          toolUses: [{ name: 'recordings_ask', input: { fileID, question: 'What drips?' } }],
        },
        { when, text: 'Checked.' },
      );

      const before = scripted.requests.length;

      const posted = await you.act('tasks.post', { to: task.taskID, text: `Check ${fileID}.` });

      invariant(posted.kind === 'done', `the message ended ${posted.kind}`);

      return waitFor(() => {
        const last = scripted.requests
          .slice(before)
          .findLast((request) => when(request))
          ?.messages.at(-1);

        invariant(last?.role === 'result', 'the task has the result');

        return last.text;
      });
    },

    // Sends the recording to the conversation, and gives its ID.
    sendRecording: async (text: string) => {
      const file = await upload('greenhouse.wav');

      await you.act('conversation.post', { text, files: [file] });

      return file;
    },
    askIn: (threadID: string, fileID: string) =>
      actIn(threadID).act('recordings.ask', { fileID, question: 'What drips?' }),

    // A recording that the thread made, such as by running code.
    writeOwnRecording: async (threadID: string) => {
      const staged = await shed.files.stage(
        { name: 'rain.wav', mediaType: 'audio/wav', bytes: buildWAVBytes(5) },
        {
          action: {
            actor: nixie.actors.assistant,
            cause: [{ type: 'threads.thread', id: threadID }],
          },
        },
      );

      const saved = await nixie.host.writePorts((wired) =>
        shed.files.save(wired, staged, { copies: [] }),
      );

      return saved.id;
    },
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

test('it lets a task listen to the recording that it made, and to none that you sent', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const fence = await ctx.createTask('Fence');
  const seeds = await ctx.createTask('Seeds');
  const own = await ctx.writeOwnRecording(fence.threadID);
  const heard = await ctx.askTask(fence, own);
  const refused = await ctx.askTask(seeds, own);

  ctx.script({
    text: 'Kept.',
    when: (request) => !request.system.includes(', a task working for '),
  });

  const sent = await ctx.sendRecording('Keep this.');
  const fromTask = await ctx.askTask(fence, sent);

  const questions = ctx.gemini.questions.length;

  const used = await ctx.readRecordingsUsed();
  const fromConversation = await ctx.askIn(CONVERSATION_THREAD_ID, sent);

  expect({
    heard,
    refused,
    questions,
    used,
    fromTask,
    fromConversation: fromConversation.kind,
  }).toStrictEqual({
    heard: expect.stringContaining('A door creaks twice.'),
    refused: expect.stringContaining('no file you can open'),
    questions: 1,
    used: 0.0085,
    fromTask: expect.stringContaining('no file you can open'),
    fromConversation: 'done',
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

test('it keeps the charge of a question that Gemini has when you disconnect', async () => {
  const ctx = await setupTest();

  await ctx.connect();

  const sent = await ctx.sendRecording('Keep this.');

  ctx.gemini.replyTo('POST /v1beta/interactions', () => new Promise<Response>(() => {}));

  const asking = ctx.askIn(CONVERSATION_THREAD_ID, sent);

  await waitFor(() => {
    expect(ctx.gemini.requests).toHaveLength(1);
  });

  await ctx.you.act('recordings.disconnect', {});

  const asked = await asking;
  const used = await ctx.readRecordingsUsed();

  expect([asked, used]).toMatchObject([
    { kind: 'sent', outcome: { kind: 'failed', mayHaveGone: true } },
    0.00925,
  ]);
});

test('it tells the assistant at once what Gemini said of a wrong key, and gives the money back', async () => {
  const ctx = await setupTest();

  await ctx.you.act('recordings.connect', { key: 'pear-pear-wrong' });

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
