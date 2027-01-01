import { expect, test } from 'bun:test';
import { defineFeature } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { timers } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import {
  SCHEDULE_MIGRATION,
  SCHEDULE_PROJECTION,
  buildCancelSchedule,
  buildEditSchedule,
  buildListSchedules,
  buildScheduleThread,
  writeDueSchedule,
  writeRetiredAgentSchedules,
} from './index.ts';
import type { SchedulePorts, ScheduleTables } from './index.ts';

async function setupTest() {
  const state = {
    unavailable: false,
    cataloguerAvailable: true,
    defaultAgent: 'cataloguer',
    ask: false,
    failAfterWrite: false,
    onOpeningWritten: () => {},
  };

  const owner = { id: 'owner', label: 'Owner' };
  const agent = { id: 'cataloguer', label: 'Cataloguer' };

  const createParts = () => {
    type Tables = ScheduleTables & { conversation_fixture: { fixture_id: string } };

    const due = timers.use<{
      readonly name: 'conversation';
      readonly tables: Tables;
      readonly subjects: 'conversation.schedule' | 'conversation.fixture';
    }>({ onDue: (tx, time) => writeDueSchedule(tx, time, ports) });

    const kit = defineFeature<Tables>()({
      name: 'conversation',
      subjects: {
        schedule: { shortIDPrefix: 'sch', forget: 'never' },
        fixture: { shortIDPrefix: 'fix', forget: 'never' },
      },
      migrations: [SCHEDULE_MIGRATION],
      uses: { due },
    });

    const ports: SchedulePorts = {
      timers: due,
      agentSubjectType: 'conversation.fixture',
      readZone: () => Promise.resolve('UTC'),
      readAuthor: (_wired, action) => {
        const identity =
          action.actor.id === owner.id
            ? ({ author: { kind: 'user' }, originThreadID: null } as const)
            : ({
                author: { kind: 'agent', agentID: agent.id },
                originThreadID: 'catalogue',
              } as const);

        return Promise.resolve(identity);
      },
      resolveAgent: (_wired, author, agentID) => {
        const defaultAgent = author.kind === 'agent' ? author.agentID : state.defaultAgent;
        const chosen = agentID ?? defaultAgent;

        const isUnavailable =
          state.unavailable || (chosen === agent.id && !state.cataloguerAvailable);

        const result = isUnavailable ? null : chosen;

        return Promise.resolve(result);
      },
      open: kit.port(async (tx, input) => {
        if (state.unavailable) {
          return { kind: 'unavailable', reason: 'The cataloguer is unavailable.' };
        }

        await tx.append({
          kind: 'conversation.fixture-opened',
          subject: tx.newSubject('conversation.fixture'),
          payload: { ...input },
        });

        state.onOpeningWritten();

        if (state.failAfterWrite) {
          throw new Error('The opening failed after writing.');
        }

        return { kind: 'opened' };
      }),
      writeHeldNotice: kit.port(async (tx, notice) => {
        await tx.append({
          kind: 'conversation.fixture-notice',
          subject: { type: 'conversation.schedule', id: notice.scheduleID },
          payload: { ...notice },
        });
      }),
    };

    const feature = kit.feature({
      operations: {
        'conversation.schedule': kit.operation(buildScheduleThread(ports)),
        'conversation.list-schedules': kit.operation(buildListSchedules(ports)),
        'conversation.edit-schedule': kit.operation(buildEditSchedule(ports)),
        'conversation.cancel-schedule': kit.operation(buildCancelSchedule(ports)),
      },
      projections: [
        kit.projection(SCHEDULE_PROJECTION),
        kit.projection({
          name: 'fixture',
          version: 1,
          kinds: ['conversation.fixture-opened', 'conversation.fixture-notice'],
          reset: () => Promise.resolve(),
          apply: () => Promise.resolve(),
          forget: () => Promise.resolve(),
        }),
      ],
    });

    const retire = kit.port((tx, agentID: string) =>
      writeRetiredAgentSchedules(tx, ports.timers, agentID),
    );

    return { feature, services: [timers.create({ readZone: ports.readZone })] as const, retire };
  };

  const first = createParts();

  const host = await startTestHost({
    features: [first.feature],
    services: first.services,
    startMs: Date.parse('2032-04-19T08:00:00Z'),
    actors: [owner, agent],
    policy: (_wired, input) =>
      Promise.resolve({
        kind:
          state.ask && input.operation === 'conversation.schedule' && input.check.kind === 'new'
            ? 'ask'
            : 'allow',
        reason: { text: 'Review the scheduled opening.', credits: [] },
      }),
  });

  return { ...first, createParts, host, state, agent, owner: host.capability() };
}

test('it creates and edits a schedule with times less than fifteen minutes apart', async () => {
  const ctx = await setupTest();

  const schedule = {
    repeat: { frequency: 'minutely', interval: 2, starts: '2032-04-20' },
    zone: 'UTC',
    catchUp: 'once',
  } as const;

  const created = await ctx.owner.act('conversation.schedule', {
    message: 'Check the instrument.',
    when: { schedule },
  });

  invariant(created.kind === 'done', () => JSON.stringify(created));

  const edited = await ctx.owner.act('conversation.edit-schedule', {
    scheduleID: created.value.scheduleID,
    when: { schedule: { ...schedule, repeat: { ...schedule.repeat, interval: 3 } } },
  });

  expect(edited.kind).toBe('done');
});

test('it rolls back a failed opening and opens once after two restarts', async () => {
  const ctx = await setupTest();

  const dueAtMs = ctx.host.clock.now() + 60_000;

  const made = await ctx.owner.act('conversation.schedule', {
    message: 'Check the returned maps.',
    when: { at: dueAtMs },
  });

  invariant(made.kind === 'done', 'the schedule was accepted');

  ctx.state.failAfterWrite = true;

  ctx.host.clock.advance(60_000);

  await ctx.host.runWorker('timers.due-timers');

  const rolledBack = await ctx.host.readKindPayloads('conversation.fixture-opened');

  ctx.state.failAfterWrite = false;

  const next = ctx.createParts();

  const afterFailure = await ctx.host.restart([next.feature], next.services);

  afterFailure.clock.advance(60_000);

  await afterFailure.runWorker('timers.due-timers');

  const last = ctx.createParts();

  const afterOpening = await afterFailure.restart([last.feature], last.services);

  await afterOpening.runWorker('timers.due-timers');

  expect({
    rolledBack,
    opened: await afterOpening.readKindPayloads('conversation.fixture-opened'),
  }).toStrictEqual({
    rolledBack: [],
    opened: [
      expect.objectContaining({
        payload: {
          scheduleID: made.value.scheduleID,
          dueAtMs,
          key: `${made.value.scheduleID}/${String(dueAtMs)}`,
          agentID: ctx.agent.id,
          message: 'Check the returned maps.',
          author: { kind: 'user' },
          setBy: { kind: 'user' },
          originThreadID: null,
        },
      }),
    ],
  });
});

test.each([
  { slot: '2033-01-08T09:00:00Z', next: '2033-01-15T09:00:00Z' },
  { slot: '2033-07-02T08:00:00Z', next: '2033-07-09T08:00:00Z' },
])('it keeps the weekly London slot and its author across restart at $slot', async (row) => {
  const ctx = await setupTest();

  const dueAtMs = Date.parse(row.slot);

  ctx.host.clock.advance(dueAtMs - 60_000 - ctx.host.clock.now());

  const created = await ctx.owner.act('conversation.schedule', {
    message: 'Check the brass instruments.',
    when: {
      schedule: {
        repeat: { frequency: 'weekly', byDay: ['sat'], at: ['09:00'] },
        zone: 'Europe/London',
        catchUp: 'once',
      },
    },
  });

  invariant(created.kind === 'done', 'the schedule was accepted');

  const next = ctx.createParts();

  const restarted = await ctx.host.restart([next.feature], next.services);

  const owner = restarted.capability();

  const before = await owner.act('conversation.list-schedules', {});

  await restarted.runWorker('timers.due-timers');

  const early = await restarted.readKindPayloads('conversation.fixture-opened');

  restarted.clock.advance(60_000);

  await restarted.runWorker('timers.due-timers');
  await restarted.runWorker('timers.due-timers');

  const opened = await restarted.readKindPayloads('conversation.fixture-opened');
  const listed = await owner.act('conversation.list-schedules', {});

  expect(before).toMatchObject({ kind: 'done', value: { items: [{ nextAtMs: dueAtMs }] } });
  expect(early).toStrictEqual([]);

  expect(opened).toStrictEqual([
    expect.objectContaining({
      payload: {
        scheduleID: created.value.scheduleID,
        dueAtMs,
        key: `${created.value.scheduleID}/${String(dueAtMs)}`,
        agentID: ctx.agent.id,
        message: 'Check the brass instruments.',
        author: { kind: 'user' },
        setBy: { kind: 'user' },
        originThreadID: null,
      },
    }),
  ]);

  expect(listed).toMatchObject({
    kind: 'done',
    value: { items: [{ scheduleID: created.value.scheduleID, nextAtMs: Date.parse(row.next) }] },
  });
});

test('it keeps the author after a time edit, changes the author after a text edit and preserves openings after cancellation', async () => {
  const ctx = await setupTest();

  const agent = ctx.host.host.capability(ctx.agent, ['conversation.edit-schedule']);
  const startMs = ctx.host.clock.now();

  const set = await ctx.owner.act('conversation.schedule', {
    message: 'Count damaged books.',
    when: { at: startMs + 60_000 },
  });

  invariant(set.kind === 'done', 'the schedule was accepted');

  const scheduleID = set.value.scheduleID;

  await agent.act('conversation.edit-schedule', {
    scheduleID,
    when: { schedule: { repeat: { frequency: 'hourly' }, zone: 'UTC', catchUp: 'once' } },
  });

  ctx.host.clock.advance(60_000);

  await ctx.host.runWorker('timers.due-timers');

  ctx.host.clock.advance(59 * 60_000);

  await ctx.host.runWorker('timers.due-timers');

  await agent.act('conversation.edit-schedule', {
    scheduleID,
    message: 'Count damaged books and maps.',
  });

  ctx.host.clock.advance(3_600_000);

  await ctx.host.runWorker('timers.due-timers');
  await ctx.owner.act('conversation.cancel-schedule', { scheduleID });

  ctx.host.clock.advance(3_600_000);

  await ctx.host.runWorker('timers.due-timers');

  const opened = await ctx.host.readKindPayloads('conversation.fixture-opened');

  expect(opened).toMatchObject([
    {
      payload: {
        author: { kind: 'user' },
        setBy: { kind: 'user' },
        originThreadID: null,
        dueAtMs: startMs + 3_600_000,
        message: 'Count damaged books.',
      },
    },
    {
      payload: {
        author: { kind: 'agent', agentID: ctx.agent.id },
        setBy: { kind: 'user' },
        originThreadID: 'catalogue',
        dueAtMs: startMs + 7_200_000,
        message: 'Count damaged books and maps.',
      },
    },
  ]);
});

test('it holds an unavailable opening with a notice and cancels it on retirement', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('conversation.schedule', {
    message: 'Check the binding.',
    when: { at: ctx.host.clock.now() + 60_000 },
    agentID: ctx.agent.id,
  });

  ctx.state.unavailable = true;

  ctx.host.clock.advance(60_000);

  await ctx.host.runWorker('timers.due-timers');

  const held = await ctx.owner.act('conversation.list-schedules', {});

  ctx.state.unavailable = false;

  await ctx.host.host.writePorts((wired) => ctx.retire(wired, ctx.agent.id));

  ctx.host.clock.advance(60_000);

  await ctx.host.runWorker('timers.due-timers');

  expect({
    held,
    retired: await ctx.owner.act('conversation.list-schedules', {}),
    notices: await ctx.host.readKindPayloads('conversation.fixture-notice'),
    opened: await ctx.host.readKindPayloads('conversation.fixture-opened'),
  }).toMatchObject({
    held: {
      kind: 'done',
      value: {
        items: [{ state: 'held', nextAtMs: null, reason: 'The cataloguer is unavailable.' }],
      },
    },
    retired: { kind: 'done', value: { items: [{ state: 'cancelled', nextAtMs: null }] } },
    notices: [{ payload: { reason: 'The cataloguer is unavailable.' } }],
    opened: [],
  });
});

test('it opens only the newest acceptable occurrence when several times passed', async () => {
  const ctx = await setupTest();

  const startMs = ctx.host.clock.now();

  await ctx.owner.act('conversation.schedule', {
    message: 'Check the book drop.',
    when: { schedule: { repeat: { frequency: 'hourly' }, zone: 'UTC', catchUp: 'once' } },
  });

  ctx.host.clock.advance(190 * 60_000);

  await ctx.host.runWorker('timers.due-timers');

  const opened = await ctx.host.readKindPayloads('conversation.fixture-opened');

  expect(opened).toMatchObject([{ payload: { dueAtMs: startMs + 180 * 60_000 } }]);
});

test('it commits one opening when the host crashes before the timer can commit', async () => {
  const ctx = await setupTest();

  const dueAtMs = ctx.host.clock.now() + 60_000;

  await ctx.owner.act('conversation.schedule', {
    message: 'Count the books in the repair cart.',
    when: { at: dueAtMs },
  });

  const next = ctx.createParts();
  const restarted = Promise.withResolvers<typeof ctx.host>();

  ctx.state.onOpeningWritten = () => {
    ctx.state.onOpeningWritten = () => {};

    restarted.resolve(ctx.host.crash([next.feature], next.services));
  };

  ctx.host.clock.advance(60_000);
  void ctx.host.runWorker('timers.due-timers');

  const recovered = await restarted.promise;

  await recovered.runWorker('timers.due-timers');

  const afterCommit = ctx.createParts();

  const afterCrash = await recovered.crash([afterCommit.feature], afterCommit.services);

  await afterCrash.runWorker('timers.due-timers');

  const opened = await afterCrash.readKindPayloads('conversation.fixture-opened');

  expect(opened).toMatchObject([
    { payload: { dueAtMs, message: 'Count the books in the repair cart.' } },
  ]);
});

test.each([true, false])(
  'it keeps the agent shown on a schedule card across restart (available: %s)',
  async (available) => {
    const ctx = await setupTest();

    ctx.state.ask = true;

    const key = { once: 'catalogue/count-maps' };

    const input = {
      message: 'Count the maps.',
      when: { at: ctx.host.clock.now() + 60_000 },
      agentID: ctx.agent.id,
    };

    const asked = await ctx.owner.act('conversation.schedule', input, key);

    invariant(asked.kind === 'asked', 'the schedule waits for approval');

    const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', 'the questions read');

    const [card] = questions.value;

    invariant(card?.description.kind === 'drawn', 'the schedule has a card');

    ctx.state.defaultAgent = 'archivist';
    ctx.state.cataloguerAvailable = available;

    const next = ctx.createParts();

    const restarted = await ctx.host.restart([next.feature], next.services);

    const owner = restarted.capability();

    const pending = await owner.act('conversation.schedule', input, key);

    const answer = await owner.act('kernel.answer', {
      questionID: card.id,
      seenDescriptionVersion: card.description.version,
      choice: 'approve',
    });

    invariant(answer.kind === 'done', 'the answer was recorded');

    const replay = await owner.act('conversation.schedule', input, key);

    const different = await owner.act(
      'conversation.schedule',
      { ...input, message: 'Count the books.' },
      key,
    );

    const listed = await owner.act('conversation.list-schedules', {});

    invariant(listed.kind === 'done', 'the schedules read');

    const expected = available
      ? { kind: 'done' }
      : {
          kind: 'refused',
          refusal: {
            kind: 'unavailable',
            sentence: 'Choose an available agent for the scheduled thread.',
          },
        };

    expect({
      fields: card.description.value.fields,
      pending,
      answer: answer.value,
      replay,
      different,
      agents: listed.value.items.map((schedule) => schedule.agentID),
    }).toStrictEqual({
      fields: expect.arrayContaining([{ label: 'Agent', value: ctx.agent.id }]),
      pending: asked,
      answer: {
        kind: 'answered',
        result: expect.objectContaining(expected),
      },
      replay: expect.objectContaining({ ...expected, actionID: asked.actionID }),
      different: { kind: 'diverged', operation: 'conversation.schedule', once: key.once },
      agents: available ? [ctx.agent.id] : [],
    });
  },
);

test('it requires a fresh approval if the user’s default agent changes after asking', async () => {
  const ctx = await setupTest();

  ctx.state.ask = true;

  const key = { once: 'catalogue/count-atlases' };

  const input = {
    message: 'Count the atlases.',
    when: { at: ctx.host.clock.now() + 60_000 },
  };

  const asked = await ctx.owner.act('conversation.schedule', input, key);

  invariant(asked.kind === 'asked', 'the schedule waits for approval');

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const [card] = questions.value;

  invariant(card?.description.kind === 'drawn', 'the schedule has a card');

  ctx.state.defaultAgent = 'archivist';

  const next = ctx.createParts();

  const restarted = await ctx.host.restart([next.feature], next.services);

  const owner = restarted.capability();

  const pending = await owner.act('conversation.schedule', input, key);

  const stale = await owner.act('kernel.answer', {
    questionID: card.id,
    seenDescriptionVersion: card.description.version,
    choice: 'approve',
  });

  invariant(stale.kind === 'done' && stale.value.kind === 'stale', 'the old card is stale');

  const beforeApproval = await owner.act('conversation.list-schedules', {});

  invariant(beforeApproval.kind === 'done', 'the schedules read');

  const current = await owner.act('kernel.questions', { state: 'open' });

  invariant(current.kind === 'done', 'the questions read');

  const [redrawn] = current.value;

  invariant(redrawn?.description.kind === 'drawn', 'the schedule still has a card');

  const answered = await owner.act('kernel.answer', {
    questionID: card.id,
    seenDescriptionVersion: redrawn.description.version,
    choice: 'approve',
  });

  invariant(answered.kind === 'done', 'the answer was recorded');

  const replay = await owner.act('conversation.schedule', input, key);

  const different = await owner.act(
    'conversation.schedule',
    { ...input, message: 'Count the books.' },
    key,
  );

  const listed = await owner.act('conversation.list-schedules', {});

  invariant(listed.kind === 'done', 'the schedules read');

  expect({
    fields: card.description.value.fields,
    pending,
    redrawnFields: stale.value.current.fields,
    beforeApproval: beforeApproval.value.items,
    answered: answered.value,
    replay,
    different,
    agents: listed.value.items.map((schedule) => schedule.agentID),
  }).toStrictEqual({
    fields: expect.arrayContaining([
      {
        label: 'Agent',
        value: 'The agent who asked, or cataloguer if you asked.',
      },
    ]),
    pending: asked,
    redrawnFields: expect.arrayContaining([
      { label: 'Agent', value: 'The agent who asked, or archivist if you asked.' },
    ]),
    beforeApproval: [],
    answered: { kind: 'answered', result: expect.objectContaining({ kind: 'done' }) },
    replay: expect.objectContaining({ kind: 'done', actionID: asked.actionID }),
    different: { kind: 'diverged', operation: 'conversation.schedule', once: key.once },
    agents: ['archivist'],
  });
});

test('it applies an existing agent limit to explicit and inferred scheduled openings', async () => {
  const ctx = await setupTest();

  ctx.state.defaultAgent = 'archivist';

  const access = ctx.host.limitedCapability(
    ['conversation.schedule'],
    [{ type: 'conversation.fixture', in: [ctx.agent.id] }],
  );

  const input = {
    message: 'Count the receipts.',
    when: { at: ctx.host.clock.now() + 60_000 },
  };

  const explicit = await access.actByName('conversation.schedule', {
    ...input,
    agentID: 'archivist',
  });

  const inferred = await access.actByName('conversation.schedule', input);

  const agentAccess = ctx.host.limitedCapability(
    ['conversation.schedule'],
    [{ type: 'conversation.fixture', in: ['archivist'] }],
    { actor: ctx.agent },
  );

  const actingAgent = await agentAccess.actByName('conversation.schedule', input);

  const allowed = await access.actByName('conversation.schedule', {
    ...input,
    agentID: ctx.agent.id,
  });

  const listed = await ctx.owner.act('conversation.list-schedules', {});

  invariant(listed.kind === 'done', 'the schedules read');

  expect({
    outcomes: [explicit.kind, inferred.kind, actingAgent.kind, allowed.kind],
    agents: listed.value.items.map((schedule) => schedule.agentID),
  }).toStrictEqual({ outcomes: ['denied', 'denied', 'denied', 'done'], agents: [ctx.agent.id] });
});

test('it schedules an approved agent request for the agent who asked', async () => {
  const ctx = await setupTest();

  ctx.state.ask = true;
  ctx.state.defaultAgent = 'archivist';

  const asked = await ctx.host.host
    .capability(ctx.agent, ['conversation.schedule'])
    .act('conversation.schedule', {
      message: 'Count the pamphlets.',
      when: { at: ctx.host.clock.now() + 60_000 },
    });

  invariant(asked.kind === 'asked', 'the schedule waits for approval');

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', 'the questions read');

  const [card] = questions.value;

  invariant(card?.description.kind === 'drawn', 'the schedule has a card');

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: card.id,
    seenDescriptionVersion: card.description.version,
    choice: 'approve',
  });

  const listed = await ctx.owner.act('conversation.list-schedules', {});

  invariant(answered.kind === 'done' && listed.kind === 'done', 'the answer and schedules read');

  expect({
    answered: answered.value,
    agents: listed.value.items.map((schedule) => schedule.agentID),
  }).toStrictEqual({
    answered: { kind: 'answered', result: expect.objectContaining({ kind: 'done' }) },
    agents: [ctx.agent.id],
  });
});
