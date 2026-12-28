import { expect, test } from 'bun:test';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { waitFor } from '@zgeoff/testing';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { SubjectRef } from '../core-tier/types.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import { testKernelContexts } from '../test-utils/test-kernel-contexts.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import type { WriteTx } from '../types.ts';
import { buildTestPump } from './test-utils/build-test-pump.ts';
import type { PumpOutside, PumpScope } from './test-utils/build-test-pump.ts';

async function setupTest(resultsKeptMs?: number) {
  const job = { type: 'pump.job', id: 'job-1' } as const;
  const engine = { type: 'pump.engine', id: 'engine-1' } as const;

  const outside: PumpOutside = {
    water: (bed) => Promise.resolve(`watered ${bed}`),
    prepare: () => Promise.resolve(),
    sentence: 'Tend',
    expiresAtMs: null,
    watered: [],
    sown: [],
    rounds: [],
  };

  const asks = new Set<string>();

  // How long the rules give each question, or null for no limit.
  const rules: { limitMs: number | null } = { limitMs: null };
  const build = () => buildTestPump(outside);

  // How many more times the policy lets an answer through, or null while it always does, and whether
  // it then waits on something outside the database in place of a refusal.
  const answers: { left: number | null; waits: boolean } = { left: null, waits: false };

  const pickAnswerRuling = () => {
    if (answers.left === null) {
      return 'allow';
    }

    answers.left -= 1;

    return answers.left < 0 ? 'deny' : 'allow';
  };

  const pickRuling = (operation: string, check: string) => {
    if (operation === 'kernel.answer') {
      return pickAnswerRuling();
    }

    return check === 'new' && asks.has(operation) ? 'ask' : 'allow';
  };

  const pump = build();

  const first = await startTestHost({
    features: [pump],
    ...(resultsKeptMs === undefined ? {} : { resultsKeptMs }),
    workers: 'running',
    policy: async (_wired, input) => {
      const kind = pickRuling(input.operation, input.check.kind);

      if (kind === 'deny' && answers.waits) {
        await new Promise<void>((resolve) => {
          setImmediate(resolve);
        });
      }

      return {
        kind,
        reason: { text: 'as set', credits: [] },
        ...(rules.limitMs === null ? {} : { expiresAtMs: input.atMs + rules.limitMs }),
      };
    },
  });

  const running = { host: first };

  const inPump = (work: (tx: WriteTx<PumpScope>) => Promise<void>) =>
    running.host.write(pump, work);

  // As any feature records the work it starts.
  await inPump(async (tx) => {
    await tx.append({ kind: 'pump.job-opened', subject: job });
  });

  const readCard = async (index = 0) => {
    const asked = await running.host.capability().act('kernel.questions', { state: 'open' });

    const question = asked.kind === 'done' ? asked.value[index] : undefined;

    if (question?.description.kind !== 'drawn') {
      return null;
    }

    return { questionID: question.id, seenDescriptionVersion: question.description.version };
  };

  const readExpiry = async () => {
    const asked = await running.host.capability().act('kernel.questions', { state: 'open' });

    return asked.kind === 'done' ? (asked.value[0]?.expiry ?? null) : null;
  };

  return {
    job,
    inPump,
    engine,
    outside,
    clock: first.clock,
    askAbout: (operation: string, limitMs: number | null = null) => {
      asks.add(operation);

      rules.limitMs = limitMs;
    },
    hold: (subject: typeof job | typeof engine, reason: string) =>
      inPump((tx) => tx.hold(subject, reason)),
    release: (subject: typeof job | typeof engine, reason: string) =>
      inPump((tx) => tx.release(subject, reason)),
    act: (operation: 'pump.water' | 'pump.sow', bed: string) =>
      running.host.capability(undefined, { cause: [job] }).act(operation, { bed }),
    actFor: (cause: readonly SubjectRef[], operation: 'pump.water' | 'pump.sow', bed: string) =>
      running.host.capability(undefined, { cause }).act(operation, { bed }),
    pause: (only?: SubjectRef) => {
      const request = only === undefined ? {} : { only };

      return running.host.capability().act('kernel.pause', request);
    },
    resume: (only?: SubjectRef) => {
      const request = only === undefined ? {} : { only };

      return running.host.capability().act('kernel.resume', request);
    },
    readStatus: () => running.host.capability().act('kernel.status', {}),
    sowOnce: () => running.host.capability().act('pump.sow', { bed: 'beans' }, { once: 'plant' }),
    eraseCopiedSow: () => {
      const context = testKernelContexts.get(running.host);

      invariant(context);

      return context.write(async (ktx) => {
        const row = await ktx.db
          .selectFrom('kernel_actions')
          .select('action_id')
          .where('operation', '=', 'pump.sow')
          .executeTakeFirstOrThrow();

        await context.log.erase(
          ktx.tx,
          { subject: { type: 'kernel.action', id: row.action_id } },
          { actorID: context.yourActorID, atMs: ktx.nowMs },
        );

        return row.action_id;
      });
    },
    expire: () => running.host.runWorker('kernel.result-expiry'),
    readSow: (id: string) => running.host.readActionPayloads(id),
    readRestoredFrom: () => running.host.host.restoredFrom,
    writeRestored: () => running.host.writeRestored({ copyID: 'copy-1', takenAtMs: 0 }),

    // Answers the open card at the index, the oldest first.
    answer: async (choice: 'approve' | 'reject', index = 0) => {
      const card = await readCard(index);

      if (card === null) {
        throw new Error('no question is open');
      }

      const answered = await running.host.capability().act('kernel.answer', { choice, ...card });

      return answered.kind === 'done' ? answered.value : answered;
    },
    readCard,
    readExpiry,

    // Lets the next answer begin, then stops allowing it, as a sign-out in between does.
    denyAnswersOnceBegun: () => {
      answers.left = 2;
    },

    // Lets the next answer begin, then has the policy wait outside the database.
    waitOnAnswersOnceBegun: () => {
      answers.left = 2;
      answers.waits = true;
    },

    // The database refuses to let go of the approval that was held first.
    jamOldestAnswer: () =>
      running.host.store.withWriteTransaction(async (tx) => {
        await sql`
          create trigger jam_answer before delete on kernel_held_answers
          when old.at_ms = (select min(at_ms) from kernel_held_answers)
          begin select raise(abort, 'the valve is stuck'); end
        `.execute(KERNEL_OWNER.toTables(tx));
      }),
    putOff: async (laterUntilMs: number) => {
      const card = await readCard();

      if (card === null) {
        throw new Error('no question is open');
      }

      await running.host
        .capability()
        .act('kernel.answer', { choice: 'later', laterUntilMs, ...card });
    },

    // Forgets the bed that the first sowing made.
    forgetBed: async () => {
      const [notice] = running.host.notices;
      const result = notice?.result;
      const sown = z.object({ value: z.object({ bedID: z.string() }) }).parse(result);

      await running.host
        .capability()
        .act('kernel.forget', { subject: { type: 'pump.bed', id: sown.value.bedID } });
    },
    readHeldAnswerKinds: async () => {
      const payloads = await running.host.readKindPayloads('kernel.answer-held');

      return payloads.map((payload) => payload.kind);
    },

    // When the user approved each action that its caller heard of late.
    listApprovalTimes: () =>
      running.host.notices.map((notice) => notice.question?.approvedAtMs ?? null),
    readSends: async () => {
      const page = await running.host.capability().act('kernel.activity', {});

      return page.kind === 'done'
        ? page.value.records.flatMap((record) => record.sends.map((send) => send.outcome))
        : [];
    },
    restart: async () => {
      running.host = await running.host.restart([build()]);
    },
    rebuild: async () => {
      await seedStaleProjections(running.host.store);

      running.host = await running.host.restart([build()]);
    },
    readRows: () =>
      running.host.store.withReadTransaction(async (tx) => {
        const db = KERNEL_OWNER.toTables(tx);

        return {
          questions: await db.selectFrom('kernel_questions').selectAll().execute(),
          heldAnswers: await db.selectFrom('kernel_held_answers').selectAll().execute(),
        };
      }),
    crash: async () => {
      running.host = await running.host.crash([build()]);
    },
  };
}

test('it keeps a send of held work waiting, and sends it once the hold is lifted', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job, 'limit');
  await ctx.act('pump.water', 'peas');

  await waitForQuiet();

  const before = [...ctx.outside.watered];

  await ctx.release(ctx.job, 'limit');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  expect(before).toStrictEqual([]);
});

test('it keeps a send queued under a pause waiting after a crash, and sends it once when resumed', async () => {
  const ctx = await setupTest();

  await ctx.pause();
  await ctx.act('pump.water', 'peas');
  await ctx.crash();

  await waitForQuiet();

  const before = [...ctx.outside.watered];

  await ctx.resume();

  await waitForQuiet();

  expect({ before, watered: ctx.outside.watered }).toStrictEqual({
    before: [],
    watered: ['peas'],
  });
});

test('it waits for the last of two holds', async () => {
  const ctx = await setupTest();

  await ctx.hold(ctx.job, 'limit');
  await ctx.hold(ctx.job, 'frost');
  await ctx.act('pump.water', 'peas');
  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  const before = [...ctx.outside.watered];

  await ctx.release(ctx.job, 'frost');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  expect(before).toStrictEqual([]);
});

test('it records the answer of an attempt that was out when the pause landed', async () => {
  const ctx = await setupTest();

  const reply = Promise.withResolvers<string>();

  ctx.outside.water = () => reply.promise;

  await ctx.act('pump.water', 'peas');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  await ctx.pause();

  reply.resolve('watered peas');

  await waitForQuiet();

  const sends = await ctx.readSends();

  expect(sends).toStrictEqual(['done']);
});

type HoldSeed = (ctx: Awaited<ReturnType<typeof setupTest>>) => Promise<unknown>;

test.each([
  {
    name: 'a hold on its own work',
    hold: ((ctx) => ctx.hold(ctx.job, 'taken')) satisfies HoldSeed,
    expected: ['peas', 'peas'],
  },
  {
    name: 'a hold on what it uses',
    hold: ((ctx) => ctx.hold(ctx.engine, 'taken')) satisfies HoldSeed,
    expected: ['peas'],
  },
  {
    name: 'a pause of all of nixie',
    hold: ((ctx) => ctx.pause()) satisfies HoldSeed,
    expected: ['peas'],
  },
])('it tries a refused send again only as $name allows', async (row) => {
  const ctx = await setupTest();

  ctx.outside.water = (_bed, attempt) =>
    attempt === 1 ? Promise.reject(new Error('busy')) : Promise.resolve('watered');

  await ctx.act('pump.water', 'peas');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  await waitForQuiet();

  await row.hold(ctx);

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.outside.watered).toStrictEqual([...row.expected]);
});

test('it keeps the next try of a refused send waiting for a hold on what it uses, when that also asked for it', async () => {
  const ctx = await setupTest();

  ctx.outside.water = () => Promise.reject(new Error('busy'));

  await ctx.actFor([ctx.engine], 'pump.water', 'peas');

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  await waitForQuiet();

  await ctx.hold(ctx.engine, 'taken');

  ctx.clock.advance(60_000);

  await waitForQuiet();

  expect(ctx.outside.watered).toStrictEqual(['peas']);
});

test('it holds an approval of held work, runs it once when the hold is lifted, and tells the caller when the user approved', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  ctx.outside.expiresAtMs = 5000;

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');

  ctx.clock.advance(1000);

  const approvedAtMs = ctx.clock.now();

  const answer = await ctx.answer('approve');

  // Past the question's own time, which an approval given in time outlives.
  ctx.clock.advance(60_000);

  await waitForQuiet();

  const before = [...ctx.outside.sown];

  await ctx.release(ctx.job, 'limit');

  await waitFor(() => {
    expect(ctx.outside.sown).toStrictEqual(['beans']);
  });

  await waitForQuiet();

  const card = await ctx.readCard();

  const approvals = ctx.listApprovalTimes();

  expect({ answer, before, sown: ctx.outside.sown, card, approvals }).toStrictEqual({
    answer: {
      kind: 'held',
      by: [{ subject: ctx.job, reason: 'pump.limit', sinceMs: expect.any(Number) }],
    },
    before: [],
    sown: ['beans'],
    card: null,
    approvals: [approvedAtMs],
  });
});

test('it keeps a held approval once the item that the action wrote is forgotten', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');
  await ctx.release(ctx.job, 'limit');

  await waitFor(() => {
    expect(ctx.listApprovalTimes()).toHaveLength(1);
  });

  const before = await ctx.readHeldAnswerKinds();

  await ctx.forgetBed();

  const after = await ctx.readHeldAnswerKinds();

  expect({ before, after }).toStrictEqual({ before: ['present'], after: ['present'] });
});

test('it holds an approval of work that uses a held subject', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.engine, 'repair');

  const answer = await ctx.answer('approve');

  await waitForQuiet();

  expect({ answer, sown: ctx.outside.sown }).toStrictEqual({
    answer: {
      kind: 'held',
      by: [{ subject: ctx.engine, reason: 'pump.repair', sinceMs: expect.any(Number) }],
    },
    sown: [],
  });
});

test('it runs a held approval after a restart', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.pause();
  await ctx.answer('approve');
  await ctx.restart();

  await waitForQuiet();

  const before = [...ctx.outside.sown];

  await ctx.resume();

  await waitFor(() => {
    expect(ctx.outside.sown).toStrictEqual(['beans']);
  });

  expect(before).toStrictEqual([]);
});

test('it asks again, with the full time to answer, when the card changed while the approval was held', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow', 60_000);

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  ctx.outside.sentence = 'Tend twice';

  // Past the time the question had.
  ctx.clock.advance(90_000);

  await waitForQuiet();

  const releasedAtMs = ctx.clock.now();

  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  ctx.clock.advance(59_999);

  await waitForQuiet();

  const expiry = await ctx.readExpiry();

  ctx.clock.advance(1);

  await waitForQuiet();

  const card = await ctx.readCard();

  expect({ sown: ctx.outside.sown, expiry, card }).toStrictEqual({
    sown: [],
    expiry: { atMs: releasedAtMs + 60_000, source: 'policy' },
    card: null,
  });
});

test('it asks again, with the full time to answer, when a restore drops the held approval, and keeps that through a rebuild', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow', 60_000);

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  // Past the time the question had.
  ctx.clock.advance(90_000);

  await waitForQuiet();

  const restoredAtMs = ctx.clock.now();

  await ctx.writeRestored();

  await waitForQuiet();

  const live = await ctx.readRows();

  await ctx.rebuild();

  const rebuilt = await ctx.readRows();

  await ctx.resume();
  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  const expiry = await ctx.readExpiry();

  expect({ sown: ctx.outside.sown, expiry, rebuilt }).toStrictEqual({
    sown: [],
    expiry: { atMs: restoredAtMs + 60_000, source: 'policy' },
    rebuilt: live,
  });
});

test('it runs the other held approvals when nixie fails to give one of them again', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.hold(ctx.job, 'limit');
  await ctx.act('pump.sow', 'beans');
  await ctx.answer('approve');

  ctx.clock.advance(1);

  await ctx.act('pump.sow', 'peas');

  const second = await ctx.answer('approve', 1);

  await ctx.jamOldestAnswer();

  await waitForQuiet();

  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  expect({ second: second.kind, sown: ctx.outside.sown }).toStrictEqual({
    second: 'held',
    sown: ['peas'],
  });
});

test('it gives a question that asked again its own length of time when the user puts it off', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow', 60_000);

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  ctx.outside.sentence = 'Tend twice';

  ctx.clock.advance(90_000);

  await waitForQuiet();

  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  const untilMs = ctx.clock.now() + 200_000;

  await ctx.putOff(untilMs);

  const expiry = await ctx.readExpiry();

  expect(expiry).toStrictEqual({ atMs: untilMs + 60_000, source: 'policy' });
});

test('it rejects only held approvals for the exact cause and leaves unanswered cards open', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.pause();
  await ctx.act('pump.sow', 'beans');
  await ctx.answer('approve');

  ctx.clock.advance(1);

  await ctx.actFor([{ ...ctx.job, id: 'job-2' }], 'pump.sow', 'peas');
  await ctx.answer('approve', 1);

  ctx.clock.advance(1);

  await ctx.actFor([{ type: 'pump.engine', id: ctx.job.id }], 'pump.sow', 'leeks');
  await ctx.answer('approve', 2);

  ctx.clock.advance(1);

  await ctx.act('pump.sow', 'onions');

  const unanswered = await ctx.readCard(3);

  await ctx.inPump((tx) => tx.rejectHeldApprovals(ctx.job, 'The work ended.'));
  await ctx.resume();

  await waitForQuiet();

  expect({ sown: ctx.outside.sown.toSorted(), card: await ctx.readCard() }).toStrictEqual({
    sown: ['leeks', 'peas'],
    card: unanswered,
  });
});

test('it rolls the cancellation back with the write that asked for it', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  await expect(
    ctx.inPump(async (tx) => {
      await tx.rejectHeldApprovals(ctx.job, 'The work ended.');

      throw new Error('the write failed');
    }),
  ).rejects.toThrow('the write failed');

  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  expect(ctx.outside.sown).toStrictEqual(['beans']);
});

test('it lets the user reject after approving held work', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.hold(ctx.job, 'limit');
  await ctx.answer('approve');

  const rejected = await ctx.answer('reject');

  await ctx.release(ctx.job, 'limit');

  await waitForQuiet();

  expect({ rejected, sown: ctx.outside.sown }).toMatchObject({
    rejected: { kind: 'answered', result: { kind: 'rejected' } },
    sown: [],
  });
});

test('it ends what an approval had begun when the hold landed', async () => {
  const ctx = await setupTest();

  const ready = Promise.withResolvers<void>();
  const begun = Promise.withResolvers<void>();

  ctx.askAbout('pump.sow');

  ctx.outside.prepare = () => {
    begun.resolve();

    return ready.promise;
  };

  await ctx.act('pump.sow', 'beans');

  const answering = ctx.answer('approve');

  await begun.promise;

  await ctx.hold(ctx.job, 'limit');

  ready.resolve();

  const answer = await answering;

  expect(answer).toMatchObject({ kind: 'answered', result: { kind: 'done' } });
});

test('it lets one piece of work go on while the rest is paused', async () => {
  const ctx = await setupTest();

  await ctx.pause();
  await ctx.act('pump.water', 'peas');
  await ctx.resume(ctx.job);

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  const status = await ctx.readStatus();

  expect(status).toMatchObject({
    kind: 'done',
    value: { holds: [{ reason: 'kernel.paused' }], leftOut: [], refusedPlaces: [] },
  });
});

test("it keeps a send of work let through a pause waiting on a restored store's hold", async () => {
  const ctx = await setupTest();

  await ctx.writeRestored();
  await ctx.pause();
  await ctx.resume(ctx.job);
  await ctx.act('pump.water', 'peas');

  await waitForQuiet();

  const before = [...ctx.outside.watered];

  await ctx.resume();

  await waitFor(() => {
    expect(ctx.outside.watered).toStrictEqual(['peas']);
  });

  expect(before).toStrictEqual([]);
});

test("it lets no work through a later pause when it was resumed under only a restored store's hold", async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');
  await ctx.writeRestored();
  await ctx.resume(ctx.job);
  await ctx.pause();

  const answer = await ctx.answer('approve');

  expect(answer).toStrictEqual({
    kind: 'held',
    by: [
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.paused',
        sinceMs: 0,
      },
      {
        subject: { type: 'kernel.everything', id: 'everything' },
        reason: 'kernel.restored',
        sinceMs: 0,
      },
    ],
  });
});

test('#restoredFrom names the copy a store was restored from until the user resumes nixie, across a restart and a rebuild', async () => {
  const ctx = await setupTest();

  const before = ctx.readRestoredFrom();

  await ctx.writeRestored();
  await ctx.restart();

  const restored = ctx.readRestoredFrom();

  await ctx.pause();
  await ctx.rebuild();

  const rebuilt = ctx.readRestoredFrom();

  await ctx.resume();

  const resumed = ctx.readRestoredFrom();

  await ctx.restart();

  expect([before, restored, rebuilt, resumed, ctx.readRestoredFrom()]).toStrictEqual([
    null,
    'copy-1',
    'copy-1',
    null,
    null,
  ]);
});

test('it refuses to pause a subject nixie has never seen', async () => {
  const ctx = await setupTest();
  const paused = await ctx.pause({ type: 'pump.job', id: 'job-9' });

  expect(paused).toMatchObject({
    kind: 'refused',
    refusal: { code: 'unknown-subject', subject: { type: 'pump.job', id: 'job-9' } },
  });
});

test('it keeps the time of the first pause when nixie is paused again', async () => {
  const ctx = await setupTest();

  await ctx.pause();

  ctx.clock.advance(5000);

  await ctx.pause();

  const status = await ctx.readStatus();

  expect(status).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: {
      holds: [
        {
          subject: { type: 'kernel.everything', id: 'everything' },
          reason: 'kernel.paused',
          sinceMs: 0,
        },
      ],
      failing: [],
      leftOut: [],
      refusedPlaces: [],
    },
  });
});

test('it starts no worker while nixie is paused, and starts it at once when resumed', async () => {
  const ctx = await setupTest();

  await waitForQuiet();

  await ctx.pause();

  const before = ctx.outside.rounds.length;

  ctx.clock.advance(3_600_000);

  await waitForQuiet();

  const during = ctx.outside.rounds.length;

  await ctx.resume();

  await waitFor(() => {
    expect(ctx.outside.rounds.length).toBe(before + 1);
  });

  expect(during).toBe(before);
});

test.each(['approve', 'reject'] as const)(
  'it keeps no answer to %s, held or not, once the policy stops allowing it before the write',
  async (choice) => {
    const ctx = await setupTest();

    ctx.askAbout('pump.sow');

    await ctx.act('pump.sow', 'beans');
    await ctx.pause();

    const card = await ctx.readCard();

    ctx.denyAnswersOnceBegun();

    const answered = await ctx.answer(choice);

    await ctx.resume();

    const stillOpen = await ctx.readCard();

    expect({ answered, stillOpen, sown: ctx.outside.sown }).toStrictEqual({
      answered: {
        kind: 'denied',
        actionID: expect.any(String),
        reason: { text: 'as set', credits: [] },
      },
      stillOpen: card,
      sown: [],
    });
  },
);

test('it denies an answer, and keeps none, when the policy waits outside the database as it rules again', async () => {
  const ctx = await setupTest();

  ctx.askAbout('pump.sow');

  await ctx.act('pump.sow', 'beans');

  const card = await ctx.readCard();

  ctx.waitOnAnswersOnceBegun();

  const answered = await ctx.answer('reject');
  const stillOpen = await ctx.readCard();

  expect({ answered, stillOpen }).toStrictEqual({
    answered: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: {
        text: 'the rules waited on something outside the database, so they could not decide at the commit check',
        credits: [],
      },
    },
    stillOpen: card,
  });
});

test.each(['approved', 'preparing'])(
  'it keeps a restored %s action erased through replay under its key',
  async (stage) => {
    const ctx = await setupTest();

    const ready = Promise.withResolvers<void>();
    const begun = Promise.withResolvers<void>();

    ctx.outside.prepare = () => {
      begun.resolve();

      return ready.promise;
    };

    if (stage === 'approved') {
      ctx.askAbout('pump.sow');

      await ctx.sowOnce();
    }

    // The old process never returns from prepare. Only the restored host continues.
    void (stage === 'approved' ? ctx.answer('approve') : ctx.sowOnce());

    await begun.promise;

    const id = await ctx.eraseCopiedSow();

    await ctx.writeRestored();
    await ctx.crash();

    const restored = await ctx.readSow(id);

    await ctx.rebuild();

    const replay = await ctx.sowOnce();
    const rebuilt = await ctx.readSow(id);

    expect(restored).toMatchObject({ started: { kind: 'erased' }, settled: { kind: 'erased' } });
    expect(rebuilt).toStrictEqual(restored);
    expect(replay).toMatchObject({ kind: 'failed', actionID: id });
    expect(ctx.outside.sown).toStrictEqual([]);
  },
);

test('it keeps an approval when its provisional result expires before a restore', async () => {
  const ctx = await setupTest(1000);

  ctx.askAbout('pump.sow');

  const asked = await ctx.sowOnce();

  invariant(asked.kind === 'asked');

  const original = await ctx.readCard();

  invariant(original !== null);

  ctx.clock.advance(1000);

  await ctx.expire();

  const expired = await ctx.readSow(asked.actionID);

  await ctx.writeRestored();
  await ctx.rebuild();

  const card = await ctx.readCard();

  expect(expired).toMatchObject({
    started: { kind: 'present' },
    settled: { kind: 'erased', why: 'expiry' },
  });

  expect(card?.questionID).toBe(original.questionID);
});
