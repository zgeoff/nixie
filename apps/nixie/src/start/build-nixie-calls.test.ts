import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { startStandInGrok } from '@heynixie/speech-xai/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { buildStandInNetwork } from '../test-utils/recover/build-stand-in-network.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { systemIDs } from './system-ids.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';
import { startTestNixie } from './test-utils/start-test-nixie.ts';

async function setupTest() {
  const line = z.object({ who: z.string(), text: z.string().nullable() });
  const page = z.object({ entries: z.array(line) });
  const folder = mkdtempSync(join(tmpdir(), 'nixie-calls-'));
  const speech = startStandInGrok({ key: 'plum-plum-plum-plum' });

  onTestFinished(async () => {
    await speech.stop();

    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const noted = Array.from({ length: 8 }, () => ({ text: 'Noted.' }));
  const scripted = buildScriptedProvider(noted);

  // The summary asks the conversation's model too, with no tools, and at no fixed time beside its turns.
  const summaries = buildScriptedProvider([]);
  const clock = buildJourneyClock(Date.parse('2030-11-04T10:00:00Z'));

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC', ownerName: 'Marlow' },
    deps: {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      model: {
        ...buildScriptedModels(),
        harness: () => ({
          stream: (request, signal) => {
            const asked = request.tools.length === 0 ? summaries : scripted;

            return asked.provider.stream(request, signal);
          },
        }),
      },
    },
    network: buildStandInNetwork(
      {
        localOrigins: new Set(),
        fetch: () => Promise.reject(new Error('the test reaches nothing else')),
        connect: () => Promise.reject(new Error('the test opens no other socket')),
      },
      { 'https://api.grok.com': speech.url },
    ),
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  onTestFinished(() => nixie.stop({ graceMs: 0 }));

  const signedIn = await signInDevice(nixie, 'Desk');

  const desk = nixie.youOn(signedIn.sessionID);

  await desk.act('calls.connect', { key: 'plum-plum-plum-plum' });

  const readSession = (index: number) => {
    const session = speech.sessions[index];

    invariant(session !== undefined, 'no speech session is open yet');

    return session;
  };

  return {
    nixie,
    desk,
    speech,
    summaries,
    clock,
    readSession,

    // Starts a call as the page does, with a browser that plays each reply at once.
    startCall: async () => {
      const call = await desk.act('calls.start', { tabID: 'tab-one-1' });

      invariant(call.kind === 'done', `the call ended ${JSON.stringify(call)}`);

      const [sound] = nixie.connections;

      invariant(sound !== undefined, 'a call has a connection for its sound');

      const heard: string[] = [];

      const browser = sound.open(
        { callID: call.value.callID },
        {
          send: (data) => {
            if (typeof data === 'string') {
              heard.push(data);
            }

            if (typeof data === 'string' && data.startsWith('finished:')) {
              browser.receive(data.replace('finished', 'drained'));
            }

            return true;
          },
          readWaitingBytes: () => 0,
          close: () => {},
          sessionID: signedIn.sessionID,
        },
      );

      await waitFor(() => {
        expect(heard).toContain('ready');
      });

      return { callID: call.value.callID, threadID: call.value.threadID };
    },
    readLines: async (threadID: string) => {
      const read = await desk.actByName('threads.read', { threadID });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return page.parse(read.value).entries.map((entry) => [entry.who, entry.text]);
    },
    readLastRequest: () => JSON.stringify(scripted.requests.at(-1)?.messages ?? []),
  };
}

test('it tells the speech model who it speaks for, and gives it the tools of the conversation but those that make no sense on a call', async () => {
  const ctx = await setupTest();

  await ctx.startCall();

  const session = ctx.readSession(0);

  expect({
    model: session.model,
    voice: session.voice,
    namesOwner: session.instructions.includes('a live voice call with Marlow'),
    namesThread: session.instructions.includes('on the thread conversation'),
    has: ['calls_goodbye', 'notebook_write', 'tool_search'].filter((name) =>
      session.tools.includes(name),
    ),
    lacks: ['calls_ring', 'calls_brief', 'scripts_execute', 'turn_end_silently'].filter((name) =>
      session.tools.includes(name),
    ),
  }).toStrictEqual({
    model: 'grok-voice-3.0',
    voice: 'eve',
    namesOwner: true,
    namesThread: true,
    has: ['calls_goodbye', 'notebook_write', 'tool_search'],
    lacks: [],
  });
});

test('it does what you ask on a call, charges the minute, and sums the call up for the conversation', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    {
      use: [
        {
          name: 'notebook_write',
          input: { title: 'Beds', text: 'Two beds of garlic.', kind: 'note' },
        },
      ],
    },
    { say: 'It is noted.' },
  );

  const call = await ctx.startCall();

  ctx.speech.hear('Note that I planted two beds of garlic.');

  const lines = await waitFor(async () => {
    const read = await ctx.readLines(call.threadID);

    expect(read).toHaveLength(2);

    return read;
  });

  ctx.summaries.push({ text: 'Two beds of garlic are in the notebook.' });

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  await waitFor(() => {
    expect(ctx.readLastRequest()).toContain('Two beds of garlic are in the notebook.');
  });

  const spent = await ctx.desk.act('spending.read', {});

  invariant(spent.kind === 'done', 'the spending was read');

  expect({
    lines,
    result: ctx.readSession(0).results.length,
    used: spent.value.tools.find((tool) => tool.tool === 'calls.minute')?.used.day,
  }).toStrictEqual({
    lines: [
      ['user', 'Note that I planted two beds of garlic.'],
      ['assistant', 'It is noted.'],
    ],
    result: 1,
    used: 0.08,
  });
});

test('it tells the conversation once what you answered to a card, after the call that raised it', async () => {
  const ctx = await setupTest();

  ctx.speech.script(
    {
      use: [
        {
          name: 'rules_propose_mandate',
          input: {
            title: 'Garden notes',
            rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
          },
        },
      ],
    },
    { say: 'A card waits for you.' },
  );

  const call = await ctx.startCall();

  ctx.speech.hear('Let me note the garden without asking.');

  await waitFor(async () => {
    const read = await ctx.readLines(call.threadID);

    expect(read).toHaveLength(2);
  });

  ctx.summaries.push({ text: 'You asked for a rule.' });

  await ctx.desk.act('calls.hang-up', { callID: call.callID });

  await waitFor(() => {
    expect(ctx.readLastRequest()).toContain('You asked for a rule.');
  });

  const waiting = await ctx.desk.act('kernel.questions', { state: 'open' });

  invariant(waiting.kind === 'done', 'the questions were read');

  const [question] = waiting.value;

  invariant(question?.description.kind === 'drawn', 'the card still waits after the call');

  await ctx.desk.act('kernel.answer', {
    questionID: question.id,
    choice: 'reject',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(() => {
    expect(ctx.readLastRequest().match(/declined your proposal/gu)).toHaveLength(1);
  });
});

test('it ends the call as the browser that carries it signs out', async () => {
  const ctx = await setupTest();

  ctx.summaries.push({ text: 'Nothing was said.' });

  await ctx.startCall();
  await ctx.desk.act('devices.sign-out', {});

  const read = await ctx.nixie.you.act('calls.list', {});

  invariant(read.kind === 'done', 'the calls were read');

  expect(read.value.calls.map((call) => call.endedBy)).toStrictEqual(['you']);
});

test('it lets the conversation ring you, and says when no browser can', async () => {
  const ctx = await setupTest();

  const rung = await ctx.nixie.host
    .capability(ctx.nixie.actors.assistant, ['calls.ring'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('calls.ring', { reason: 'The frost comes tonight.' });

  expect(rung).toMatchObject({ kind: 'refused' });
});
