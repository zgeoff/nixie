import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it erases a moment and every copy it holds, and leaves the conversation as it was', async () => {
  const ctx = await startMomentHost();
  const look = await ctx.look('the bean bed');
  const last = await ctx.say('It is dry.');
  const kept = await ctx.keep(look, last, { title: 'The secret bed' });

  const target = { momentID: kept.momentID };

  await ctx.you('moments.note', { ...target, version: 1, text: 'Still true.' });

  const traces = await forgetAndReadTraces(ctx.host(), {
    words: 'The secret bed',
    forget: () => ctx.you('moments.forget', { ...target, version: 2 }),
  });

  const read = await ctx.you('moments.read', target);
  const record = await ctx.readRecord('home');
  const log = await ctx.host().readOpenedLog();

  expect(traces.after.filter((trace) => trace.startsWith('log: moments.'))).toStrictEqual([]);

  expect({
    before: traces.before,
    after: traces.after,
    read,
    words: record.map((message) => message.value),
    copies: log
      .filter((event) => event.envelope.kind === 'moments.tool-use-kept')
      .map((event) => event.texts),
  }).toMatchObject({
    before: expect.arrayContaining(['log: moments.moment-written', 'log: moments.moment-edited']),
    after: expect.arrayContaining(['log: kernel.action-started']),
    read: { kind: 'refused', refusal: { kind: 'not-found' } },
    words: [{ text: 'It is dry.' }],
    copies: [[]],
  });
});

test.each(['an incomplete projection', 'a missing tool subject'])(
  'it leaves a moment and its tool copy intact until a rebuild repairs %s',
  async (fault) => {
    const ctx = await startMomentHost({ omitToolSubject: fault === 'a missing tool subject' });
    const look = await ctx.look('the bean bed');
    const last = await ctx.say('It is dry.');
    const kept = await ctx.keep(look, last);

    const target = { momentID: kept.momentID, version: 1 };

    if (fault === 'an incomplete projection') {
      await seedStaleProjections(ctx.host().store, { owner: 'moments', name: 'stretches' });
    }

    const blocked = await ctx.you('moments.forget', target);
    const before = await ctx.host().readOpenedLog();

    await ctx.rebuild();

    const retried = await ctx.you('moments.forget', target);
    const after = await ctx.host().readOpenedLog();

    const collectStates = (log: typeof before) =>
      log
        .filter((event) => event.envelope.kind.startsWith('moments.'))
        .map((event) => [event.envelope.kind, event.envelope.payload.kind]);

    expect({ blocked: blocked.kind, retried: retried.kind }).toStrictEqual({
      blocked: 'failed',
      retried: 'done',
    });

    expect(collectStates(before)).toIncludeSameMembers([
      ['moments.moment-written', 'present'],
      ['moments.tool-use-kept', 'present'],
    ]);

    expect(collectStates(after)).toIncludeSameMembers([
      ['moments.moment-written', 'erased'],
      ['moments.tool-use-kept', 'erased'],
    ]);
  },
);

test('it tells the conversation nothing when you forget a moment, and still reads the notices of an earlier release', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('Draw the plan.', 'plan');
  const kept = await ctx.keep(message, message, { threadID: 'plan' });

  await ctx.seedLegacyNotice('kept', {
    momentID: kept.momentID,
    title: 'Water',
    taskName: 'Garden plan',
    keptThisWeek: 1,
  });

  await ctx.seedLegacyNotice('forgotten', { momentID: 'mom-earlier', ownerName: 'Robin' });
  await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });

  const told = await ctx.readTold();
  const record = await ctx.readRecord('home');

  expect({ told, shown: record.map((shown) => shown.type) }).toStrictEqual({
    told: [
      `Another of your tasks (Garden plan) kept a moment: Water. Moment ${kept.momentID}. Moments kept this week: 1.`,
      'Robin forgot moment mom-earlier',
    ],
    shown: [],
  });
});

test('it refuses a forget made from an older version', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.you('moments.note', { momentID: kept.momentID, version: 1, text: 'Still true.' });

  const forgotten = await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { kind: 'stale', version: 2 } });
});

test('it forgets a moment whose words no longer open', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.damage(kept.momentID);

  const forgotten = await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });
  const found = await ctx.readList({});

  expect(forgotten).toMatchObject({ kind: 'done' });
  expect(found.moments).toStrictEqual([]);
});

test.each([
  ['your note', 'you', 'moments.note', 'text'],
  ['a reflection', 'home', 'moments.reflect', 'text'],
  ['a title that you gave', 'you', 'moments.edit', 'title'],
  ['a title that the thread gave', 'home', 'moments.edit', 'title'],
])(
  'it keeps %s in the record of the action that wrote it',
  async (_words, caller, operation, field) => {
    const ctx = await startMomentHost();
    const message = await ctx.post('How is the bean bed?');
    const kept = await ctx.keep(message, message);

    const input = { momentID: kept.momentID, version: 1, [field]: 'the hidden spring' };

    await (caller === 'you' ? ctx.you(operation, input) : ctx.actAs(caller, operation, input));

    const traces = await forgetAndReadTraces(ctx.host(), {
      words: 'the hidden spring',
      forget: () => ctx.you('moments.forget', { momentID: kept.momentID, version: 2 }),
    });

    const versions = traces.after.filter((trace) => trace.startsWith('log: moments.'));

    expect({ before: traces.before, after: traces.after, versions }).toStrictEqual({
      before: expect.arrayContaining(['log: kernel.action-started', 'log: moments.moment-edited']),
      after: expect.arrayContaining(['log: kernel.action-started']),
      versions: [],
    });
  },
);
