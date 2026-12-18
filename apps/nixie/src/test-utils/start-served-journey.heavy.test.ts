import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WirePreview } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { readModelRequestTexts } from './read-model-request-texts.ts';
import { readWebClientBuild } from './read-web-client-build.ts';
import { startServedJourney } from './start-served-journey.ts';
import type { ServedJourney, ServedJourneyOptions } from './start-served-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import { writeJourneyModel } from './write-journey-model.ts';
import type { JourneyModel, JourneyModelOptions, JourneyTurn } from './write-journey-model.ts';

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
    writeModel: (turns: readonly JourneyTurn[], options: JourneyModelOptions = {}) =>
      writeJourneyModel(folder, turns, options),
    readTexts: readModelRequestTexts,

    // The clock every nixie in the test reads, pinned so the dates are the same on every run.
    clock,

    // Of the code sandboxes the model's nixie created, which the Docker adapter names after their
    // IDs, the ones Docker still holds, stopped ones too, or only the running ones.
    readCodeSandboxes: (model: JourneyModel, filter: 'all' | 'running') =>
      Bun.spawnSync([
        'docker',
        'ps',
        ...(filter === 'all' ? ['-a'] : []),
        '--no-trunc',
        '--format',
        '{{.ID}} {{.Names}}',
      ])
        .stdout.toString()
        .split('\n')
        .filter((line) => {
          const name = line.split(' ')[1] ?? '';

          return model.codeSandboxIDs.some((id) => name === `nixie-sandbox-${id}`);
        })
        .map((line) => line.split(' ')[0]),
    start: async (port: number, options: ServedJourneyOptions = {}) => {
      const served = await startServedJourney(store, port, { clock, ...options });

      running.push(served);

      return served;
    },
  };
}

test('it keeps a rule you write over the served API, and a device enrolled before a restart reads it after', async () => {
  const ctx = await setupTest();
  const first = await ctx.start(0);
  const laptop = await first.enrol('Laptop');

  const written = await first.client(laptop.token).act('rules.change', {
    kind: 'write',
    body: {
      name: 'ask before a device signs out',
      ruling: 'ask',
      effects: ['devices.sign-out'],
      note: 'Signing a device out waits for a yes.',
    },
  });

  await first.stop();

  const ruleID = written.kind === 'done' ? written.value.rule : null;

  const second = await ctx.start(first.port);
  const listed = await second.client(laptop.token).act('rules.list', {});

  expect({ written, listed }).toStrictEqual({
    written: {
      kind: 'done',
      actionID: expect.any(String),
      value: { rule: expect.stringMatching(/^u/u), version: 1 },
    },
    listed: {
      kind: 'done',
      actionID: expect.any(String),
      value: expect.arrayContaining([
        {
          item: expect.any(String),
          rule: ruleID,
          version: 1,
          state: 'active',
          atMs: expect.any(Number),
          body: {
            name: 'ask before a device signs out',
            ruling: 'ask',
            effects: ['devices.sign-out'],
            note: 'Signing a device out waits for a yes.',
          },
          issues: [],
        },
      ]),
    },
  });
});

test.each(['allow', 'ask', 'deny'] as const)(
  'it keeps serving your device and lists the issue after you save a rule that says %s and names an effect no feature has',
  async (ruling) => {
    const ctx = await setupTest();
    const served = await ctx.start(0);
    const laptop = await served.enrol('Laptop');

    await served.client(laptop.token).act('rules.change', {
      kind: 'write',
      body: { name: 'water the ferns', ruling, effects: ['garden.water'] },
    });

    const listed = await served.client(laptop.token).act('rules.list', {});

    expect(listed).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: expect.arrayContaining([
        {
          item: expect.any(String),
          rule: expect.stringMatching(/^u/u),
          version: 1,
          state: 'active',
          atMs: expect.any(Number),
          body: { name: 'water the ferns', ruling, effects: ['garden.water'] },
          issues: [
            'it names garden.water, which no installed feature has, so that name matches no action until a feature that has it is installed',
          ],
        },
      ]),
    });
  },
);

test('it signs a new device in with a host code after a restart while a rule names an effect no feature has', async () => {
  const ctx = await setupTest();
  const first = await ctx.start(0);
  const laptop = await first.enrol('Laptop');

  await first.client(laptop.token).act('rules.change', {
    kind: 'write',
    body: { name: 'water the ferns', ruling: 'deny', effects: ['garden.water'] },
  });

  await first.stop();

  const second = await ctx.start(first.port);
  const phone = await second.enrol('Phone');
  const listed = await second.client(phone.token).act('devices.list', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      {
        sessionID: laptop.sessionID,
        deviceName: 'Laptop',
        createdAtMs: expect.any(Number),
        lastUsedAtMs: expect.any(Number),
      },
      {
        sessionID: phone.sessionID,
        deviceName: 'Phone',
        createdAtMs: expect.any(Number),
        lastUsedAtMs: expect.any(Number),
      },
    ],
  });
});

test('it retires a rule naming an effect no feature has, from a device signed in while it stood', async () => {
  const ctx = await setupTest();
  const served = await ctx.start(0);
  const laptop = await served.enrol('Laptop');

  const written = await served.client(laptop.token).act('rules.change', {
    kind: 'write',
    body: { name: 'water the ferns', ruling: 'ask', effects: ['garden.water'] },
  });

  invariant(written.kind === 'done', 'the rule was not written');

  const retired = await served.client(laptop.token).act('rules.change', {
    kind: 'retire',
    rule: written.value.rule,
    base: written.value.version,
  });

  const listed = await served.client(laptop.token).act('rules.list', { state: 'retired' });

  expect(retired).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { rule: written.value.rule, version: 1 },
  });

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      {
        item: expect.any(String),
        rule: written.value.rule,
        version: 1,
        state: 'retired',
        atMs: expect.any(Number),
        body: { name: 'water the ferns', ruling: 'ask', effects: ['garden.water'] },
        issues: [
          'it names garden.water, which no installed feature has, so that name matches no action until a feature that has it is installed',
        ],
      },
    ],
  });
});

test('it refuses a device you signed out, and still refuses it after a restart', async () => {
  const ctx = await setupTest();
  const first = await ctx.start(0);
  const laptop = await first.enrol('Laptop');

  const signedOut = await first
    .client(laptop.token)
    .act('devices.sign-out', { sessionID: laptop.sessionID });

  await first.stop();

  const second = await ctx.start(first.port);

  const after = await second
    .client(laptop.token)
    .list({})
    .catch((error: unknown) => (error instanceof ORPCError ? { code: String(error.code) } : error));

  expect(signedOut).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'signed-out', signedOutAtMs: expect.any(Number) },
  });

  expect(after).toStrictEqual({ code: 'UNAUTHORIZED' });
});

test("it runs the model's notebook_write, holds its notebook_retire of that note for your approval, and runs it once you approve", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_write',
          name: 'notebook_write',
          input: { title: 'Seed order', body: 'Order the bean seeds before March.' },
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
      blocks: [{ type: 'text', text: 'The seed order note is retired.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'Note the seed order, then retire it.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('The retire waits for your approval.');
  });

  const question = await waitFor(async () => {
    const open = await you.act('kernel.questions', { state: 'open' });

    const [first] = open.kind === 'done' ? open.value : [];

    invariant(first?.description.kind === 'drawn', 'the held retire has no question yet');

    return { ...first, description: first.description };
  });

  const listedBefore = await you.act('notebook.list', {});

  const answered = await you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(() => {
    expect(model.requests).toHaveLength(4);
  });

  const listedAfter = await you.act('notebook.list', {});

  expect({
    written: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    held: ctx.readTexts(model.requests[2] ?? '{"messages":[]}'),
    question: { operation: question.operation, description: question.description },
    listedBefore,
    answered,
    notice: ctx.readTexts(model.requests[3] ?? '{"messages":[]}'),
    listedAfter,
  }).toStrictEqual({
    written: [expect.stringContaining('"kind":"written"')],
    held: [expect.stringContaining('This call has not run')],
    question: {
      operation: 'notebook.retire',
      description: {
        kind: 'drawn',
        value: {
          sentence: 'Retire the note “Seed order”',
          fields: [],
          approveLabel: 'Retire note',
        },
        version: expect.any(String),
      },
    },
    listedBefore: {
      kind: 'done',
      actionID: expect.any(String),
      value: [
        {
          noteID: expect.any(String),
          shortID: expect.any(String),
          state: 'active',
          version: 1,
          title: 'Seed order',
          tags: [],
          isPrivate: false,
          editedAtMs: expect.any(Number),
        },
      ],
    },
    answered: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'answered',
        result: expect.objectContaining({ kind: 'done', value: { kind: 'retired' } }),
      },
    },
    notice: [
      expect.stringContaining(
        'Your call to notebook.retire that waited for the owner was approved, and it ran.',
      ),
    ],
    listedAfter: { kind: 'done', actionID: expect.any(String), value: [] },
  });
});

test('it shows a second device that the first already approved the held retire, and after a restart it runs nothing again or tells the model twice', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_write',
          name: 'notebook_write',
          input: { title: 'Bean trellis', body: 'Build the bean trellis before May.' },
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
      blocks: [{ type: 'text', text: 'The trellis note is retired.' }],
      stopReason: 'end_turn',
    }),
    () => ({ blocks: [{ type: 'text', text: 'Noted.' }], stopReason: 'end_turn' }),
  ]);

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');
  const phone = await first.enrol('Phone');

  await first
    .client(laptop.token)
    .act('conversation.post', { text: 'Note the trellis, then retire it.' });

  await waitFor(async () => {
    const read = await first.client(laptop.token).act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('The retire waits for your approval.');
  });

  const question = await waitFor(async () => {
    const open = await first.client(phone.token).act('kernel.questions', { state: 'open' });

    const [held] = open.kind === 'done' ? open.value : [];

    invariant(held?.description.kind === 'drawn', 'the held retire has no question yet');

    return { ...held, description: held.description };
  });

  const answer = {
    questionID: question.id,
    choice: 'approve' as const,
    seenDescriptionVersion: question.description.version,
  };

  await first.client(laptop.token).act('kernel.answer', answer);

  const late = await first.client(phone.token).act('kernel.answer', answer);
  const owner = await first.client(phone.token).session.current({});

  await waitFor(async () => {
    const read = await first.client(laptop.token).act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('The trellis note is retired.');
  });

  await first.stop();

  const second = await ctx.start(first.port, { model });

  await second.client(laptop.token).act('conversation.post', { text: 'Thanks.' });

  const conversation = await waitFor(async () => {
    const read = await second.client(laptop.token).act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('Noted.');

    return texts;
  });

  const open = await second.client(phone.token).act('kernel.questions', { state: 'open' });
  const notes = await second.client(laptop.token).act('notebook.list', { include: 'all' });

  const notice = 'Your call to notebook.retire that waited for the owner was approved, and it ran.';

  expect({
    late,
    open,
    notes,
    conversation,
    requests: model.requests.length,
    notices: (model.requests[4] ?? '').split(notice).length - 1,
    newest: ctx.readTexts(model.requests[4] ?? '{"messages":[]}'),
  }).toStrictEqual({
    late: {
      kind: 'done',
      actionID: expect.any(String),
      value: {
        kind: 'closed',
        state: {
          kind: 'answered',
          byActorID: owner.actor.id,
          choice: 'approve',
          atMs: expect.any(Number),
          presence: null,
        },
        result: expect.objectContaining({ kind: 'done', value: { kind: 'retired' } }),
      },
    },
    open: { kind: 'done', actionID: expect.any(String), value: [] },
    notes: {
      kind: 'done',
      actionID: expect.any(String),
      value: [
        {
          noteID: expect.any(String),
          shortID: expect.any(String),
          state: 'retired',
          version: expect.any(Number),
          title: 'Bean trellis',
          tags: [],
          isPrivate: false,
          editedAtMs: expect.any(Number),
        },
      ],
    },
    conversation: [
      'Note the trellis, then retire it.',
      'The retire waits for your approval.',
      'The trellis note is retired.',
      'Thanks.',
      'Noted.',
    ],
    requests: 5,
    notices: 1,
    newest: [expect.stringMatching(/^<owner-message [^>]+>\nThanks\.\n<\/owner-message>$/u)],
  });
});

test("it refuses the model's notebook_write under your deny rule, keeps no note and asks nothing, and hands the model an error result", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_denied',
          name: 'notebook_write',
          input: { title: 'Gate code', body: 'The gate code is in the shed.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'Your rules do not let me keep that.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('rules.change', {
    kind: 'write',
    body: { name: 'keep no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  await you.act('conversation.post', { text: 'The gate code is in the shed.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('Your rules do not let me keep that.');
  });

  const notes = await you.act('notebook.list', { include: 'all' });
  const open = await you.act('kernel.questions', { state: 'open' });

  expect({
    notes,
    open,
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
  }).toStrictEqual({
    notes: { kind: 'done', actionID: expect.any(String), value: [] },
    open: { kind: 'done', actionID: expect.any(String), value: [] },
    result: [expect.stringMatching(/^The owner's rules refuse this call: /u)],
  });
});

test('it shows the model your skill on its first call of a tool the skill covers, then runs the retried call', async () => {
  const ctx = await setupTest();

  const call = { type: 'tool_use', name: 'time_now', input: {} } as const;

  const model = await ctx.writeModel([
    () => ({ blocks: [{ ...call, id: 'toolu_first' }], stopReason: 'tool_use' }),
    () => ({ blocks: [{ ...call, id: 'toolu_retried' }], stopReason: 'tool_use' }),
    () => ({ blocks: [{ type: 'text', text: 'Water them before nine.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('skills.write', {
    name: 'seedlings',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: seedlings\ndescription: Times the watering of seedlings.\ncovered-tools: [time_now]\n---\nWater seedlings before nine in the morning.\n',
      },
    ],
  });

  await you.act('conversation.post', { text: 'When should I water the seedlings?' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('Water them before nine.');
  });

  expect({
    catalog: (model.requests[0] ?? '').includes('Times the watering of seedlings.'),
    shown: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    retried: ctx.readTexts(model.requests[2] ?? '{"messages":[]}'),
    requests: model.requests.length,
  }).toStrictEqual({
    catalog: true,
    shown: [expect.stringMatching(/^time_now did not run\. The skill seedlings covers it\./u)],
    retried: [expect.stringContaining('nowMs')],
    requests: 3,
  });
});

test("it compacts a full context into the model's summary, continues from it, and keeps the summary but drops the message you forget", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [{ type: 'text', text: 'Leeks like deep trenches.' }],
      stopReason: 'end_turn',
      usage: { input: 170_000, output: 9, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    }),
    () => ({
      blocks: [{ type: 'text', text: 'SUMMARY-MARKER-71: you plant leeks in trenches.' }],
      stopReason: 'end_turn',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'Earth them up in a month.' }],
      stopReason: 'end_turn',
    }),
    () => ({ blocks: [{ type: 'text', text: 'Water them weekly.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  const planted = await you.act('conversation.post', {
    text: 'I planted LEEK-ROW-42 in trenches.',
  });

  await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.at(-1)).toBe('Leeks like deep trenches.');
  });

  await you.act('conversation.post', { text: 'What next for the leeks?' });

  await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.at(-1)).toBe('Earth them up in a month.');
  });

  invariant(planted.kind === 'done', 'your first message was not posted');

  await you.act('conversation.forget', { messageID: planted.value.messageID });
  await you.act('conversation.post', { text: 'And after that?' });

  await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.at(-1)).toBe('Water them weekly.');
  });

  const continued = model.requests[2] ?? '';
  const afterForget = model.requests[3] ?? '';

  expect({
    requests: model.requests.length,
    continuedFromSummary: continued.includes('SUMMARY-MARKER-71'),
    keptRecentExchange: continued.includes('LEEK-ROW-42'),
    summaryAfterForget: afterForget.includes('SUMMARY-MARKER-71'),
    forgottenAfterForget: afterForget.includes('LEEK-ROW-42'),
    asked: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
  }).toStrictEqual({
    requests: 4,
    continuedFromSummary: true,
    keptRecentExchange: true,
    summaryAfterForget: true,
    forgottenAfterForget: false,
    asked: [expect.stringMatching(/^<system-message type="compaction" /u)],
  });
});

test('it shows you, in Chrome on the served web client, the reply the sandboxed model gives after its tool call', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_sweet_peas',
          name: 'notebook_write',
          input: { title: 'Sweet peas', body: 'The sweet peas grow by the fence.' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I noted the sweet peas.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model, webDir: readWebClientBuild() });
  const page = await openBrowserPage(served.webURL, served.issueCode);

  await page.signIn();
  await page.send('I grow sweet peas by the fence.');

  const shown = await page.waitForText('I noted the sweet peas.', 60_000);
  const laptop = await served.enrol('Laptop');
  const notes = await served.client(laptop.token).act('notebook.list', {});

  expect({
    isYoursShown: shown.includes('I grow sweet peas by the fence.'),
    titles: notes.kind === 'done' ? notes.value.map((note) => note.title) : [],
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
  }).toStrictEqual({
    isYoursShown: true,
    titles: ['Sweet peas'],
    result: [expect.stringContaining('"kind":"written"')],
  });
});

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

  const notice = 'Your call to notebook.retire that waited for the owner was approved, and it ran.';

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

test('it runs a task the model delegates, once you approve its start, in its own sandboxed guest, and the model answers its report', async () => {
  const ctx = await setupTest();

  // One turn answers every message that waits, so the task reports only once the approval has a turn.
  const approvalHeard = Promise.withResolvers<undefined>();

  const reply = (body: string) => ({
    blocks: [
      {
        type: 'text' as const,
        text: ctx.readTexts(body).join('').includes('Report from the task')
          ? 'The task says to sow the beans.'
          : 'Noted.',
      },
    ],
    stopReason: 'end_turn',
  });

  const model = await ctx.writeModel(
    [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_task',
            name: 'tasks_start',
            input: { name: 'Seeds', brief: 'Find which seeds want sowing this week.', tools: [] },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({
        blocks: [{ type: 'text', text: 'I asked to start a task on it.' }],
        stopReason: 'end_turn',
      }),
      (body) => {
        approvalHeard.resolve(undefined);

        return reply(body);
      },
      reply,
    ],
    {
      tasks: {
        Seeds: [
          async () => {
            await approvalHeard.promise;

            return {
              blocks: [{ type: 'text', text: 'Sow the beans this week.' }],
              stopReason: 'end_turn',
            };
          },
        ],
      },
    },
  );

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const readTexts = async () => {
    const read = await you.act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await you.act('conversation.post', { text: 'What should I sow?' });

  await waitFor(async () => {
    const texts = await readTexts();

    expect(texts.at(-1)).toBe('I asked to start a task on it.');
  });

  const open = await you.act('kernel.questions', { state: 'open' });

  const [question] = open.kind === 'done' ? open.value : [];

  invariant(question?.description.kind === 'drawn', 'the held task start has no question');

  await you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  const texts = await waitFor(async () => {
    const shown = await readTexts();

    // the model answers your approval and then the report, so wait for both answers
    expect([
      shown.length,
      model.requests.length,
      shown.includes('The task says to sow the beans.'),
    ]).toStrictEqual([5, 4, true]);

    return shown;
  });

  const activity = await you.act('kernel.activity', {});

  expect({
    operation: question.operation,

    // the report can arrive before the model's answer to your approval does
    texts: [
      ...texts.slice(0, 2),
      texts.slice(2).toSorted((left, right) => (String(left) < String(right) ? -1 : 1)),
    ],
    requests: model.requests.length,
    taskRequests: model.taskRequests['Seeds']?.length,
    hasMessageTool: (model.taskRequests['Seeds']?.[0] ?? '').includes('"name":"tasks_message"'),
    hasNotebookTool: (model.taskRequests['Seeds']?.[0] ?? '').includes('"name":"notebook_write"'),
    started:
      activity.kind === 'done'
        ? activity.value.records
            .filter((record) => record.operation === 'tasks.start')
            .map((record) => record.result)
        : [],
  }).toStrictEqual({
    operation: 'tasks.start',
    texts: [
      'What should I sow?',
      'I asked to start a task on it.',
      [
        'Noted.',
        'Report from the task "Seeds":\n\nSow the beans this week.',
        'The task says to sow the beans.',
      ].toSorted(),
    ],
    requests: 4,
    taskRequests: 1,
    hasMessageTool: true,
    hasNotebookTool: false,
    started: ['done'],
  });
});

test('it runs a task the model scheduled, once you approve it, when nixie starts again after its time passed while stopped', async () => {
  const ctx = await setupTest();

  // the job falls due an hour on, which the test skips while nixie is stopped
  const atMs = ctx.clock.now() + 3_600_000;

  const reply = (body: string) => ({
    blocks: [
      {
        type: 'text' as const,
        text: ctx.readTexts(body).join('').includes('Report from the task')
          ? 'The check says the beds are dry.'
          : 'Noted.',
      },
    ],
    stopReason: 'end_turn',
  });

  const model = await ctx.writeModel(
    [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_schedule',
            name: 'tasks_schedule',
            input: {
              name: 'Watering',
              brief: 'Check whether the raised beds need water.',
              tools: [],
              at: new Date(atMs).toISOString(),
            },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({
        blocks: [{ type: 'text', text: 'I asked to schedule the check.' }],
        stopReason: 'end_turn',
      }),
      reply,
      reply,
    ],
    {
      tasks: {
        Watering: [
          () => ({ blocks: [{ type: 'text', text: 'The beds are dry.' }], stopReason: 'end_turn' }),
        ],
      },
    },
  );

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  const readTexts = async (served: ServedJourney) => {
    const read = await served.client(laptop.token).act('conversation.read', {});

    return read.kind === 'done'
      ? read.value.map((message) => (message.state === 'present' ? message.text : null))
      : [];
  };

  await first.client(laptop.token).act('conversation.post', {
    text: 'Check the raised beds shortly.',
  });

  await waitFor(async () => {
    const texts = await readTexts(first);

    expect(texts.at(-1)).toBe('I asked to schedule the check.');
  });

  const open = await first.client(laptop.token).act('kernel.questions', { state: 'open' });

  const [question] = open.kind === 'done' ? open.value : [];

  invariant(question?.description.kind === 'drawn', 'the held schedule has no question');

  const answered = await first.client(laptop.token).act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(async () => {
    const texts = await readTexts(first);

    expect(texts.at(-1)).toBe('Noted.');
  });

  const beforeStop = {
    isBeforeDue: ctx.clock.now() < atMs,
    taskRequests: model.taskRequests['Watering']?.length,
  };

  await first.stop();

  ctx.clock.advance(7_200_000);

  const second = await ctx.start(first.port, { model });

  const texts = await waitFor(async () => {
    const shown = await readTexts(second);

    expect(shown.at(-1)).toBe('The check says the beds are dry.');

    return shown;
  });

  expect({
    answered: answered.kind === 'done' ? answered.value.kind : answered.kind,
    beforeStop,
    requests: model.requests.length,
    taskRequests: model.taskRequests['Watering']?.length,
    texts,
  }).toStrictEqual({
    answered: 'answered',
    beforeStop: { isBeforeDue: true, taskRequests: 0 },
    requests: 4,
    taskRequests: 1,
    texts: [
      'Check the raised beds shortly.',
      'I asked to schedule the check.',
      'Noted.',
      'Report from the task "Watering":\n\nThe beds are dry.',
      'The check says the beds are dry.',
    ],
  });
});

test("it runs the model's code in a code sandbox and shows you the file it sends, which you can read, and the send wakes no model turn", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel(
    [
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
            name: 'code_send_file',
            input: {
              file: /"file":"(?<id>\w+)"/u.exec(ctx.readTexts(body).join(''))?.groups?.['id'],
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
    ],
    { hasCode: true },
  );

  const served = await ctx.start(0, { model });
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

  const sent = shown.find((message) => message.state === 'present' && message.file !== undefined);

  invariant(sent?.state === 'present' && sent.file !== undefined, 'the conversation shows no file');

  const opened = await you.act('code.read-file', { file: sent.file.file });
  const open = await you.act('kernel.questions', { state: 'open' });

  expect({
    requests: model.requests.length,
    hasCodeRun: (model.requests[0] ?? '').includes('"name":"code_run"'),
    ran: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    sent: {
      author: sent.author,
      text: sent.text,
      name: sent.file.name,
      mediaType: sent.file.mediaType,
    },
    opened: opened.kind === 'done' ? atob(opened.value.content) : opened.kind,
    open: open.kind === 'done' ? open.value : open.kind,
  }).toStrictEqual({
    requests: 3,
    hasCodeRun: true,
    ran: [expect.stringMatching(/^\{"kind":"ran","run":"\w+","exitCode":0,/u)],
    sent: {
      author: { kind: 'sender', sender: 'code' },
      text: 'The sowing plan',
      name: 'plan.csv',
      mediaType: 'text/csv',
    },
    opened: 'row,seeds\n1,beans\n',
    open: [],
  });
});

test('it tells the model nixie runs no code when nixie starts with no code image', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({ blocks: [{ type: 'text', text: 'I cannot run code here.' }], stopReason: 'end_turn' }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'Run the plan.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('I cannot run code here.');
  });

  const offered = model.requests[0] ?? '';

  expect({
    requests: model.requests.length,
    hasCodeRun: offered.includes('"name":"code_run"'),
    hasSendFile: offered.includes('"name":"code_send_file"'),
    hasNotebookWrite: offered.includes('"name":"notebook_write"'),
  }).toStrictEqual({
    requests: 1,
    hasCodeRun: false,
    hasSendFile: false,
    hasNotebookWrite: true,
  });
});

test("it refuses the model's code run that your deny rule covers, though nixie has a code image", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel(
    [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_run',
            name: 'code_run',
            input: { language: 'bash', program: 'echo planned' },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'Your rules refuse it.' }], stopReason: 'end_turn' }),
    ],
    { hasCode: true },
  );

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('rules.change', {
    kind: 'write',
    body: { name: 'run no code', ruling: 'deny', effects: ['code.run'] },
  });

  await you.act('conversation.post', { text: 'Run the plan.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const texts =
      read.kind === 'done'
        ? read.value.map((message) => (message.state === 'present' ? message.text : null))
        : [];

    expect(texts.at(-1)).toBe('Your rules refuse it.');
  });

  const open = await you.act('kernel.questions', { state: 'open' });

  expect({
    requests: model.requests.length,
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    open: open.kind === 'done' ? open.value : open.kind,
  }).toStrictEqual({
    requests: 2,
    result: [expect.stringContaining("The owner's rules refuse this call")],
    open: [],
  });
});

test('it keeps what the model remembers, which you can recall, and asks nothing', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_remember',
          name: 'memory_remember',
          input: { text: 'You keep bees in the orchard.', subject: 'owner' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'I will remember the bees.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('conversation.post', { text: 'I keep bees in the orchard.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const last = read.kind === 'done' ? read.value.at(-1) : undefined;
    const lastText = last?.state === 'present' ? last.text : null;

    expect(lastText).toBe('I will remember the bees.');
  });

  const recalled = await you.act('memory.recall', { query: 'bees orchard' });
  const open = await you.act('kernel.questions', { state: 'open' });

  expect({
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    recalled:
      recalled.kind === 'done'
        ? recalled.value.items.map((item) => [item.text, item.subject, item.provenance])
        : recalled.kind,
    open: open.kind === 'done' ? open.value : open.kind,
    requests: model.requests.length,
  }).toStrictEqual({
    result: [
      expect.stringMatching(/^\{"kind":"written","itemID":"\w+","shortID":"\w+","version":1\}$/u),
    ],
    recalled: [['You keep bees in the orchard.', 'owner', 'untrusted']],
    open: [],
    requests: 2,
  });
});

test("it holds the model's memory_remember under your ask rule, keeps it once you approve, and tells the model once", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_remember',
          name: 'memory_remember',
          input: { text: 'You water the figs on Sundays.', subject: 'owner' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'Remembering that waits for your approval.' }],
      stopReason: 'end_turn',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'Now I remember the figs.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('rules.change', {
    kind: 'write',
    body: { name: 'ask before remembering', ruling: 'ask', effects: ['memory.remember'] },
  });

  await you.act('conversation.post', { text: 'I water the figs on Sundays.' });

  const readLast = async () => {
    const read = await you.act('conversation.read', {});

    const last = read.kind === 'done' ? read.value.at(-1) : undefined;

    return last?.state === 'present' ? last.text : null;
  };

  await waitFor(async () => {
    const last = await readLast();

    expect(last).toBe('Remembering that waits for your approval.');
  });

  const open = await you.act('kernel.questions', { state: 'open' });

  const [question] = open.kind === 'done' ? open.value : [];

  invariant(question?.description.kind === 'drawn', 'the held memory_remember has no question');

  const recalledBefore = await you.act('memory.recall', { query: 'figs Sundays' });

  await you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(async () => {
    const last = await readLast();

    expect(last).toBe('Now I remember the figs.');
  });

  const recalledAfter = await you.act('memory.recall', { query: 'figs Sundays' });

  const notice = 'Your call to memory.remember that waited for the owner was approved, and it ran.';

  expect({
    operation: question.operation,
    held: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    texts: [recalledBefore, recalledAfter].map((recalled) =>
      recalled.kind === 'done' ? recalled.value.items.map((item) => item.text) : recalled.kind,
    ),
    requests: model.requests.length,
    notices: (model.requests[2] ?? '').split(notice).length - 1,
  }).toStrictEqual({
    operation: 'memory.remember',
    held: [expect.stringContaining("This call has not run. It waits for the owner's approval")],
    texts: [[], ['You water the figs on Sundays.']],
    requests: 3,
    notices: 1,
  });
});

test("it refuses the model's memory_remember under your deny rule, and keeps nothing", async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel([
    () => ({
      blocks: [
        {
          type: 'tool_use',
          id: 'toolu_remember',
          name: 'memory_remember',
          input: { text: 'You keep the gate code in the shed.', subject: 'owner' },
        },
      ],
      stopReason: 'tool_use',
    }),
    () => ({
      blocks: [{ type: 'text', text: 'Your rules do not let me keep that.' }],
      stopReason: 'end_turn',
    }),
  ]);

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  await you.act('rules.change', {
    kind: 'write',
    body: { name: 'remember nothing', ruling: 'deny', effects: ['memory.remember'] },
  });

  await you.act('conversation.post', { text: 'The gate code is in the shed.' });

  await waitFor(async () => {
    const read = await you.act('conversation.read', {});

    const last = read.kind === 'done' ? read.value.at(-1) : undefined;
    const lastText = last?.state === 'present' ? last.text : null;

    expect(lastText).toBe('Your rules do not let me keep that.');
  });

  const recalled = await you.act('memory.recall', {});
  const open = await you.act('kernel.questions', { state: 'open' });

  expect({
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    recalled: recalled.kind === 'done' ? recalled.value.items : recalled.kind,
    open: open.kind === 'done' ? open.value : open.kind,
  }).toStrictEqual({
    result: [expect.stringContaining("The owner's rules refuse this call")],
    recalled: [],
    open: [],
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

test('it runs code the model started once, ends it at a clean stop, removes its sandbox at the next start, and tells the model once that the run was cut off', async () => {
  const ctx = await setupTest();

  const model = await ctx.writeModel(
    [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_run',
            name: 'code_run',
            input: { language: 'bash', program: 'sleep 3; echo watered' },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({ blocks: [{ type: 'text', text: 'The run was cut off.' }], stopReason: 'end_turn' }),
    ],
    { hasCode: true },
  );

  const first = await ctx.start(0, { model });
  const laptop = await first.enrol('Laptop');

  await first.client(laptop.token).act('conversation.post', { text: 'Run the watering job.' });

  await waitFor(() => {
    const [running] = ctx.readCodeSandboxes(model, 'running');

    invariant(running !== undefined, 'no code sandbox runs yet');

    expect(Bun.spawnSync(['docker', 'top', running]).stdout.toString()).toContain('sleep 3');
  });

  await first.stop();

  const runningAfterStop = ctx.readCodeSandboxes(model, 'running');

  const second = await ctx.start(first.port, { model });

  const texts = await waitFor(
    async () => {
      const read = await second.client(laptop.token).act('conversation.read', {});

      const shown =
        read.kind === 'done'
          ? read.value.map((message) => (message.state === 'present' ? message.text : null))
          : [];

      expect(shown.at(-1)).toBe('The run was cut off.');

      return shown;
    },
    { timeoutMs: 20_000 },
  );

  expect({
    runningAfterStop,
    sandboxesCreated: model.codeSandboxIDs.length,
    afterRestart: ctx.readCodeSandboxes(model, 'all'),
    requests: model.requests.length,
    result: ctx.readTexts(model.requests[1] ?? '{"messages":[]}'),
    texts,
  }).toStrictEqual({
    runningAfterStop: [],
    sandboxesCreated: 1,
    afterRestart: [],
    requests: 2,
    result: [
      'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.',
    ],
    texts: ['Run the watering job.', 'The run was cut off.'],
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

test("it streams the conversation's turns to a following client and none of a delegated task's", async () => {
  const ctx = await setupTest();

  // One turn answers every message that waits, so the task reports only once the approval has a turn.
  const approvalHeard = Promise.withResolvers<undefined>();

  const reply = (body: string) => ({
    blocks: [
      {
        type: 'text' as const,
        text: ctx.readTexts(body).join('').includes('Report from the task')
          ? 'The task says to sow the beans.'
          : 'Noted.',
      },
    ],
    stopReason: 'end_turn',
  });

  const model = await ctx.writeModel(
    [
      () => ({
        blocks: [
          {
            type: 'tool_use',
            id: 'toolu_task',
            name: 'tasks_start',
            input: { name: 'Seeds', brief: 'Find which seeds want sowing this week.', tools: [] },
          },
        ],
        stopReason: 'tool_use',
      }),
      () => ({
        blocks: [{ type: 'text', text: 'I asked to start a task on it.' }],
        stopReason: 'end_turn',
      }),
      (body) => {
        approvalHeard.resolve(undefined);

        return reply(body);
      },
      reply,
    ],
    {
      tasks: {
        Seeds: [
          async () => {
            await approvalHeard.promise;

            return {
              blocks: [{ type: 'text', text: 'Sow the broad beans this week.' }],
              stopReason: 'end_turn',
            };
          },
        ],
      },
    },
  );

  const served = await ctx.start(0, { model });
  const laptop = await served.enrol('Laptop');

  const you = served.client(laptop.token);

  const controller = new AbortController();

  const stream = await you.follow({ previews: true }, { signal: controller.signal });

  const previews: WirePreview[] = [];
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

  await you.act('conversation.post', { text: 'What should I sow?' });

  const question = await waitFor(async () => {
    const open = await you.act('kernel.questions', { state: 'open' });

    const [asked] = open.kind === 'done' ? open.value : [];

    invariant(asked?.description.kind === 'drawn', 'the held task start has no question');

    return { id: asked.id, version: asked.description.version };
  });

  await you.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.version,
  });

  await waitFor(() => {
    expect(
      previews.filter((preview) => preview.kind === 'turn-ended').length,
    ).toBeGreaterThanOrEqual(3);

    expect(model.taskRequests['Seeds']).toHaveLength(1);
    expect(model.requests).toHaveLength(4);
  });

  expect({
    threads: [...new Set(previews.map((preview) => preview.threadID))],
    taskText: JSON.stringify(previews).includes('broad beans'),
    briefText: JSON.stringify(previews).includes('want sowing'),
    toolUses: previews.filter((preview) => preview.kind === 'tool-use'),
  }).toStrictEqual({
    threads: ['conversation'],
    taskText: false,
    briefText: false,
    toolUses: [
      {
        kind: 'tool-use',
        threadID: 'conversation',
        turnID: expect.any(String),
        name: 'tasks_start',
      },
    ],
  });
});
