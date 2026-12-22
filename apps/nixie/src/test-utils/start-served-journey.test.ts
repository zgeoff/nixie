import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildImpPort } from '@heynixie/sandbox-imp';
import { startFakeImp } from '@heynixie/sandbox-imp/test-utils';
import { isRecord } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney, ServedJourneyOptions } from './start-served-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyTurn } from './write-journey-model.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-served-journey-'));

  const running: ServedJourney[] = [];

  // Bun runs these hooks first in, first out: every nixie stops before its folder goes.
  onTestFinished(async () => {
    await Promise.all(running.map((served) => served.stop()));

    await rm(folder, { recursive: true, force: true });
  });

  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  const store = await writeInstalledStore(folder, Date.UTC(2026, 11, 16, 12));

  return {
    writeModel: (turns: readonly JourneyTurn[]) => writeJourneyModel(folder, turns),
    readTexts: readModelRequestTexts,

    // The system prompt and the tool names of one model request.
    readPrompt: (body: string | undefined) => {
      const parsed: unknown = JSON.parse(body ?? '{}');
      const request = isRecord(parsed) ? parsed : {};
      const tools = Array.isArray(request['tools']) ? request['tools'] : [];

      return {
        system: JSON.stringify(request['system'] ?? ''),
        toolNames: tools.flatMap((tool: unknown) =>
          isRecord(tool) && typeof tool['name'] === 'string' ? [tool['name']] : [],
        ),
      };
    },

    // The starter rules allow this one, so a test of an approval writes the rule that asks.
    askBefore: async (you: ReturnType<ServedJourney['client']>, operation: string) => {
      const written = await you.act('rules.change', {
        kind: 'write',
        body: { name: `ask before ${operation}`, ruling: 'ask', effects: [operation] },
      });

      invariant(written.kind === 'done', `the rule ended ${written.kind}`);
    },

    // The clock every nixie in the test reads, pinned so the dates are the same on every run.
    clock,
    start: async (port: number, options: ServedJourneyOptions = {}) => {
      const served = await startServedJourney(store, port, { clock, ...options });

      running.push(served);

      return served;
    },
  };
}

test("it keeps the model's held notebook_retire open across a restart, runs it once you approve on the restarted nixie, and tells the model once", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_write',
          name: 'notebook_write',
          input: { title: 'Onion sets', body: 'Plant the onion sets in April.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    (body) => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_retire',
          name: 'notebook_retire',
          input: {
            noteID: /"noteID":"(?<id>\w+)"/u.exec(ctx.readTexts(body).join(''))?.groups?.['id'],
          },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'The retire waits for your approval.' }],
      stopReason: 'end_turn',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'The onion note is retired.' }],
      stopReason: 'end_turn',
    }),
    () => ({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  const readTexts = async (served: ServedJourney) => {
    const read = await served.client(laptop.token).act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await ctx.askBefore(first.client(laptop.token), 'notebook.retire');

  await first.client(laptop.token).act('conversation.post', {
    text: 'Note the onion sets, then retire it.',
  });

  await waitFor(async () => {
    const texts = await readTexts(first);

    expect(texts.at(-1)).toBe('The retire waits for your approval.');
  });

  await first.stop();

  const second = await ctx.start(first.port, { model });

  const question = await waitFor(async () => {
    const open = await second.client(laptop.token).act('kernel.questions', { state: 'open' });

    const [held] = open.kind === 'done' ? open.value : [];

    invariant(
      held?.description.kind === 'drawn',
      'the held retire has no question after the restart',
    );

    return { ...held, description: held.description };
  });

  const listedBefore = await second.client(laptop.token).act('notebook.list', { include: 'all' });

  const answered = await second.client(laptop.token).act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(async () => {
    const texts = await readTexts(second);

    expect(texts.at(-1)).toBe('The onion note is retired.');
  });

  await second.client(laptop.token).act('conversation.post', { text: 'Thanks.' });

  const conversation = await waitFor(async () => {
    const texts = await readTexts(second);

    expect(texts.at(-1)).toBe('Noted.');

    return texts;
  });

  const listedAfter = await second.client(laptop.token).act('notebook.list', { include: 'all' });

  const notice = 'Approved by your human, ';

  expect({
    states: [listedBefore, listedAfter].map((listed) =>
      listed.kind === 'done' ? listed.value.map((note) => [note.title, note.state]) : null,
    ),
    answered: answered.kind === 'done' ? answered.value.kind : answered.kind,
    conversation,
    requests: model.requests.length,
    noticeInReply: ctx.readTexts(model.requests[3] ?? '{"messages":[]}'),
    noticesInLast: (model.requests[4] ?? '').split(notice).length - 1,
    newest: ctx.readTexts(model.requests[4] ?? '{"messages":[]}'),
  }).toStrictEqual({
    states: [[['Onion sets', 'active']], [['Onion sets', 'retired']]],
    answered: 'answered',
    conversation: [
      'Note the onion sets, then retire it.',
      'The retire waits for your approval.',
      'The onion note is retired.',
      'Thanks.',
      'Noted.',
    ],
    requests: 5,
    noticeInReply: [expect.stringContaining(notice)],
    noticesInLast: 1,
    newest: [expect.stringMatching(/^<owner-message [^>]+>\nThanks\.\n<\/owner-message>$/u)],
  });
});

test('it brings a pinned memory into the model request after a restart, and leaves it out once you forget it', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_remember',
          name: 'memory_remember',
          input: { text: 'You keep bees at HIVE-MARK-91.', subject: 'owner', isPinned: true },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
    () => ({
      blocks: [{ type: 'text', text: 'Your bees are at the mark.' }],
      stopReason: 'end_turn',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I hold nothing about your bees.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  const readLast = async (served: ServedJourney) => {
    const read = await served.client(laptop.token).act('conversation.read', {});

    const last = read.kind === 'done' ? read.value.at(-1) : undefined;

    return last?.state === 'present' ? last.text : null;
  };

  await first
    .client(laptop.token)
    .act('conversation.post', { text: 'Remember where my bees are.' });

  await waitFor(async () => {
    const last = await readLast(first);

    expect(last).toBe('Noted.');
  });

  await first.stop();

  const second = await ctx.start(first.port, { model });

  const you = second.client(laptop.token);

  await you.act('conversation.post', { text: 'Where are my bees?' });

  await waitFor(async () => {
    const last = await readLast(second);

    expect(last).toBe('Your bees are at the mark.');
  });

  const recalled = await you.act('memory.recall', {});

  const [item] = recalled.kind === 'done' ? recalled.value.items : [];

  invariant(item !== undefined, 'the pinned memory did not survive the restart');

  await you.act('memory.forget', { item: item.itemID, version: item.version });
  await you.act('conversation.post', { text: 'And now, where are my bees?' });

  await waitFor(async () => {
    const last = await readLast(second);

    expect(last).toBe('I hold nothing about your bees.');
  });

  const pinnedLine = /\] You keep bees at HIVE-MARK-91\./u;

  const after = await you.act('memory.recall', {});

  expect({
    pinnedAfterRestart: pinnedLine.test(model.requests[2] ?? ''),
    pinnedAfterForget: pinnedLine.test(model.requests[3] ?? ''),
    recalled: after.kind === 'done' ? after.value.items : after.kind,
    requests: model.requests.length,
  }).toStrictEqual({
    pinnedAfterRestart: true,
    pinnedAfterForget: false,
    recalled: [],
    requests: 4,
  });
});

test("it streams the model's reply word by word to a client following the served live stream", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        { type: 'text', text: 'Dusk ' },
        { type: 'text', text: 'suits ' },
        { type: 'text', text: 'tomatoes.' },
      ],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const controller = new AbortController();

  const stream = await you.follow({ previews: true }, { signal: controller.signal });

  const previews: unknown[] = [];
  const kinds: string[] = [];

  const done = (async () => {
    try {
      for await (const event of stream) {
        kinds.push(event.kind);

        if (event.kind === 'preview') {
          previews.push(event.preview);
        }
      }
    } catch {
      // nixie stops before this test's own cleanup, which resets the stream
    }
  })();

  onTestFinished(async () => {
    controller.abort();

    await done;
  });

  await waitFor(() => {
    expect(kinds).toContain('opened');
  });

  await you.act('conversation.post', { text: 'When to water?' });

  await waitFor(() => {
    expect(previews.at(-1)).toMatchObject({ kind: 'turn-ended' });
  });

  expect(previews).toStrictEqual([
    { kind: 'turn-started', threadID: 'conversation', turnID: expect.any(String) },
    { kind: 'text-delta', threadID: 'conversation', turnID: expect.any(String), text: 'Dusk ' },
    { kind: 'text-delta', threadID: 'conversation', turnID: expect.any(String), text: 'suits ' },
    {
      kind: 'text-delta',
      threadID: 'conversation',
      turnID: expect.any(String),
      text: 'tomatoes.',
    },
    {
      kind: 'turn-ended',
      threadID: 'conversation',
      turnID: expect.any(String),
      outcome: 'finished',
    },
  ]);
});

test('it tells the model how long nixie was off while a reminder came due', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Water the beans.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  await first.client(laptop.token).act('reminders.set', {
    text: 'water the beans',
    dueAtMs: ctx.clock.now() + 3_600_000,
  });

  await first.stop();

  ctx.clock.advance(7_200_000);

  await ctx.start(0, { model });

  await waitFor(() => {
    expect(model.requests).toHaveLength(1);
  });

  expect(model.requests[0]).toContain('You were held from 12:00 to 14:00 (2 h).');
});

test("it shows the model the owner name and wakes the idle conversation with the owner's time, once NIXIE_WAKE_AFTER has passed", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'Hello.' }], stopReason: 'end_turn' }),
    () => ({ blocks: [{ type: 'text', text: 'Nothing is due.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, {
    model: {
      ...model,
      env: {
        ...model.env,
        NIXIE_OWNER_NAME: 'Robin Ashgrove',
        NIXIE_OWNER_ZONE: 'Australia/Sydney',
        NIXIE_WAKE_AFTER: '15m',
      },
    },
  });

  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'Hi.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const messages = read.kind === 'done' ? read.value : [];

    expect(messages).toHaveLength(2);
  });

  ctx.clock.advance(921_000);

  await waitFor(() => {
    expect(model.requests).toHaveLength(2);
  });

  const first = ctx.readPrompt(model.requests[0]);
  const woken = ctx.readPrompt(model.requests[1]);

  // the clock starts at 12:00 UTC, which is 23:00 in Sydney
  expect({
    heard: ctx.readTexts(model.requests[0] ?? '{"messages":[]}'),
    namesOwner: first.system.includes('Robin Ashgrove'),
    woke: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    isWakeExplained: woken.system.includes(
      'The clock occasionally wakes you when nothing else has.',
    ),
    canEndSilently: woken.toolNames.includes('turn_end_silently'),
  }).toStrictEqual({
    heard: [
      expect.stringMatching(
        /^<owner-message id="\w+" from="Robin Ashgrove" sent="[^"]+" session="Laptop">\nHi\.\n<\/owner-message>$/u,
      ),
    ],
    namesOwner: true,
    woke: [expect.stringMatching(/^It's 23:1\d\.$/u)],
    isWakeExplained: true,
    canEndSilently: true,
  });
});

test('it starts while the sandbox host is down, shows what keeps failing without its token, and answers the waiting message once the host is back', async () => {
  const ctx = await setupTest();

  const scripted = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'The leeks went in.' }], stopReason: 'end_turn' }),
  ]);

  const imp = await startFakeImp();

  imp.impd.fail('system/info', {
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: "can't check bean42 yet",
  });

  const port = buildImpPort({ url: imp.impd.url, token: 'bean42' });
  const host = { isDown: true, tries: 0 };

  const model: JourneyModel = {
    ...scripted,
    ports: {
      ...scripted.ports,
      openRuntime: (settings, images) =>
        Promise.resolve({
          reason: 'the host refused the connection',
          connect: async () => {
            host.tries += 1;

            if (host.isDown) {
              await port.readFeatures();
            }

            const runtime = await scripted.ports.openRuntime(settings, images);

            invariant(!('connect' in runtime), 'the scripted runtime waits for no host');

            return runtime;
          },
        }),
    },
  };

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await you.act('conversation.post', { text: 'Which bed did I plant?' });

  // Each advance ends the wait before one try.
  await waitFor(() => {
    ctx.clock.advance(1000);

    expect(host.tries).toBeGreaterThan(2);
  });

  const failing = await waitFor(async () => {
    const status = await you.act('kernel.status', {});

    const shown = JSON.stringify(status);

    expect(shown).toInclude('sandboxes.host');

    return shown;
  });

  const whileDown = await readTexts();

  host.isDown = false;

  await waitFor(async () => {
    ctx.clock.advance(1000);

    const texts = await readTexts();

    expect(texts).toHaveLength(2);
  });

  const answered = await readTexts();
  const recovered = await you.act('kernel.status', {});

  expect({
    failing,
    whileDown,
    answered,
    isStillFailing: JSON.stringify(recovered).includes('sandboxes.host'),
    printed: served.lines.filter((line) => line.startsWith('worker warning: ')),
  }).toStrictEqual({
    failing: expect.stringContaining("can't check [secret removed] yet"),
    whileDown: ['Which bed did I plant?'],
    answered: ['Which bed did I plant?', 'The leeks went in.'],
    isStillFailing: false,
    printed: ["worker warning: sandboxes.host: can't check [secret removed] yet"],
  });
});
