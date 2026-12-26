import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setupTestRuntime } from '@heynixie/sandbox-docker/test-utils';
import type { Clock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildSearchTurn } from './build-search-turn.ts';
import { createTestStack } from './create-test-stack.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney } from './start-served-journey.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';
import { writeJourneyStore } from './write-journey-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-code-journey-'));

  const running: ServedJourney[] = [];

  // Bun runs these hooks first in, first out: every nixie stops before its folder goes.
  onTestFinished(async () => {
    await Promise.all(running.map((served) => served.stop()));

    await rm(folder, { recursive: true, force: true });
  });

  // as root with writable work folders, as the code image's VM runs it
  const code = await setupTestRuntime({ writablePaths: ['/work', '/opt/nixie'] });

  const journey = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  // Each wait that nixie began, so a test can skip one once it has.
  const waits: { readonly delayMs: number; readonly signal: AbortSignal | undefined }[] = [];

  const clock: Clock = {
    ...journey,
    sleep: (delayMs, signal) => {
      waits.push({ delayMs, signal });

      return journey.sleep(delayMs, signal);
    },
  };

  const store = await writeJourneyStore(folder);

  return {
    writeModel: (turns: readonly JourneyTurn[]) =>
      writeJourneyModel(folder, turns, createTestStack(), { code: code.runtime }),
    readTexts: readModelRequestTexts,

    codeSandboxIDs: code.made,

    // Of the code sandboxes that nixie created, which the Docker runtime names after their
    // IDs, the ones Docker still holds, stopped ones too, or only the running ones.
    readCodeSandboxes: (filter: 'all' | 'running') => {
      const listed = Bun.spawnSync([
        'docker',
        'ps',
        ...(filter === 'all' ? ['-a'] : []),
        '--no-trunc',
        '--format',
        '{{.ID}} {{.Names}}',
      ]);

      invariant(listed.success, `docker ps failed: ${listed.stderr.toString()}`);

      return listed.stdout
        .toString()
        .split('\n')
        .filter((line) => {
          const name = line.split(' ')[1] ?? '';

          return [...code.made].some((id) => name === `nixie-sandboxes-${id}`);
        })
        .map((line) => line.split(' ')[0]);
    },

    // Stops nixie, and skips the time that a stop gives to work under way.
    stopPastGrace: async (served: ServedJourney) => {
      waits.length = 0;

      const stopping = served.stop();

      // A wait whose signal has aborted is one that the stop ended, such as the heartbeat's.
      await waitFor(() => {
        const live = waits.filter((wait) => wait.signal?.aborted !== true);

        expect(live.map((wait) => wait.delayMs)).toContain(30_000);
      });

      journey.advance(30_000);

      await stopping;
    },
    start: async (port: number, model: JourneyModel) => {
      const served = await startServedJourney(store, port, { clock, model });

      running.push(served);

      return served;
    },
  };
}

test("it runs the model's code in a code sandbox and shows you the file it sends, which you can read, and the send wakes no model turn", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    buildSearchTurn(['code_run', 'files_send']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_run',
          name: 'code_run',
          input: {
            language: 'bash',
            program: String.raw`mkdir -p out && printf "row,seeds\n1,beans\n" > out/plan.csv`,
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    (body) => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_send',
          name: 'files_send',
          input: {
            fileID: /"file":"(?<id>\w+)"/u.exec(ctx.readTexts(body).join(''))?.groups?.['id'],
            caption: 'The sowing plan',
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I sent you the plan.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, model);
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'Make me a sowing plan file.' });

  const shown = await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const messages = read.kind === 'done' ? read.value : [];

    expect(
      messages.map((message) => (message.state === 'present' ? message.text : null)),
    ).toContain('I sent you the plan.');

    return messages;
  });

  const sent = shown.find((message) => message.state === 'present' && message.files !== undefined);

  invariant(
    sent?.state === 'present' && sent.files !== undefined,
    'the conversation shows no file',
  );

  const fetched = await you.openFile(sent.files[0] ?? '');

  const opened = fetched.kind === 'opened' ? fetched.file : null;

  const open = await you.act('kernel.questions', { state: 'open' });

  expect({
    requests: model.requests.length,
    hasCodeRun: (model.requests[1] ?? '').includes('"name":"code_run"'),
    ran: ctx.readTexts(model.requests[2] ?? '{"messages":[]}').at(-1),
    sent: { author: sent.author, text: sent.text, files: sent.files.length },
    opened: opened === null ? fetched.kind : { name: opened.name, text: await opened.text() },
    open: open.kind === 'done' ? open.value : open.kind,
  }).toStrictEqual({
    requests: 4,
    hasCodeRun: true,
    ran: expect.stringMatching(/^\{"kind":"ran","run":"\w+","exitCode":0,/u),
    sent: {
      author: { kind: 'actor', actorID: expect.any(String) },
      text: 'The sowing plan',
      files: 1,
    },
    opened: { name: 'plan.csv', text: 'row,seeds\n1,beans\n' },
    open: [],
  });
});

test('it runs code the model started once, ends it and removes its sandbox when the grace of a clean stop is over, and tells the model once that the run was cut off', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    buildSearchTurn(['code_run']),
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_run',
          name: 'code_run',
          input: { language: 'bash', program: 'sleep 30; echo watered' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'The run was cut off.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.start(0, model);
  const laptop = await first.enrol('Laptop');

  await first.client(laptop.token).act('conversation.post', { text: 'Run the watering job.' });

  await waitFor(() => {
    const [running] = ctx.readCodeSandboxes('running');

    invariant(running !== undefined, 'no code sandbox runs yet');

    expect(Bun.spawnSync(['docker', 'top', running]).stdout.toString()).toContain('sleep 30');
  });

  await ctx.stopPastGrace(first);

  const afterStop = ctx.readCodeSandboxes('all');

  const second = await ctx.start(first.port, model);

  const texts = await waitFor(async () => {
    const read = await second.client(laptop.token).act('conversation.read', {});

    const shown =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(shown.at(-1)).toBe('The run was cut off.');

    return shown;
  });

  expect({
    afterStop,
    sandboxesCreated: ctx.codeSandboxIDs.size,
    afterRestart: ctx.readCodeSandboxes('all'),
    requests: model.requests.length,
    timesTold:
      (model.requests[2] ?? '').split(
        "This call was interrupted, and nixie doesn't know whether it ran. Check before you do it again.",
      ).length - 1,
    texts,
  }).toStrictEqual({
    afterStop: [],
    sandboxesCreated: 1,
    afterRestart: [],
    requests: 3,
    timesTold: 1,
    texts: ['Run the watering job.', 'The run was cut off.'],
  });
});
