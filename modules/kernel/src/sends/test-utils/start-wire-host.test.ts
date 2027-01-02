import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { waitForAbort } from '../../act/test-utils/wait-for-abort.ts';
import { done } from '../../authoring/done.ts';
import { NeedsUserError } from '../../authoring/needs-user-error.ts';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { StillWorkingError } from '../../authoring/still-working-error.ts';
import { createKernelPorts } from '../../feature-kit/create-kernel-ports.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { waitForQuiet } from '../../test-utils/wait-for-quiet.ts';
import type { ActionResult, ProbeResult } from '../../types.ts';
import { buildTestWire } from './build-test-wire.ts';
import type { Line, WireAttempt, WireTerms } from './build-test-wire.ts';
import { startWireHost } from './start-wire-host.ts';

type WireHost = Awaited<ReturnType<typeof startWireHost>>;

function setupTest() {
  // How an office can meet an attempt.
  const office = {
    // Says nothing, and never hears that nixie gave up.
    silent: () => new Promise<string>(() => {}),
    unanswered: (wire: WireAttempt) => waitForAbort(wire.signal),
    lost: () => Promise.reject(new Error('the line went dead')),
    busy: () =>
      Promise.reject(
        new SendRefusedError('the office is busy', { changed: 'nothing', canClear: true }),
      ),
    asking: () =>
      Promise.reject(new NeedsUserError('north asks: which street?', { changed: 'nothing' })),
    askingAfter: () =>
      Promise.reject(
        new NeedsUserError('north asks: which street?', {
          fields: [{ label: 'Street', edit: { path: ['street'], kind: 'text' } }],
          changed: 'unknown',
        }),
      ),
    working: () => Promise.reject(new StillWorkingError({ lookAtMs: 60_000 })),
    finds: (found: ProbeResult<string>) => () => Promise.resolve(found),

    // An office that keeps no book has nothing to look in.
    keeps: (found: ProbeResult<string> | null): Line['look'] =>
      found && (() => Promise.resolve(found)),
  };

  const begin = async (line: Line, meets: Line['attempt']) => {
    line.attempt = meets;
    line.look = office.finds({ kind: 'unknown' });

    const host = await startWireHost(line);
    const sent = await host.send('north 7', { job: 'j-1' });

    return { host, sent };
  };

  // Brings the one wire of the job j-1 to where its next step is the one named.
  const seed = {
    'an attempt': (line: Line) => begin(line, office.busy),
    'an answer to a question before an attempt': (line: Line) => begin(line, office.asking),
    'the end of an attempt that is out': (line: Line) => begin(line, office.unanswered),
    'a probe': (line: Line) => begin(line, office.lost),
    'a probe after your answer': async (line: Line) => {
      const begun = await begin(line, office.askingAfter);

      await begun.host.answer('approve', { street: 'Fern Row' });

      return begun;
    },
    'a look at work that goes on': (line: Line) => begin(line, office.working),
    'your answer whether it went': async (line: Line) => {
      const begun = await begin(line, office.lost);

      await begun.host.pass(60_000);

      return begun;
    },
  };

  const events = {
    forget: (host: WireHost, sent: ActionResult) => {
      invariant(sent.kind === 'sending', `the wire ended ${sent.kind}`);

      return host.forget(sent.actionID);
    },
    stop: (host: WireHost) => host.stopJob('j-1'),
    restart: (host: WireHost) => host.restart(),
    crash: (host: WireHost) => host.crash(),
    pause: (host: WireHost) => host.pause(),
  };

  return {
    // A line whose office answers each wire, and that has no probe.
    buildLine: (terms: WireTerms = {}): Line => ({
      terms,
      attempt: () => Promise.resolve('receipt-1'),
      look: null,
      attempts: [],
      looks: [],
      ended: [],
    }),
    office,
    seed,
    events,

    // Long enough for a limit, its grace, a probe and the first wait before another attempt.
    passThrough: async (host: WireHost) => {
      await host.pass(65_000);
      await host.pass(65_000);
      await host.pass(65_000);
    },
    readEnd: async (host: WireHost, line: Line) => {
      const questions = await host.readQuestions();

      return {
        sends: await host.readSends(),
        questions: questions.map((question) => question.reason.kind),
        attempts: line.attempts.length,
        looks: line.looks.length,
      };
    },
  };
}

test('it supplies the validated wire to impact only when checking an attempt', async () => {
  const ctx = setupTest();
  const line: Line = { ...ctx.buildLine(), impacts: [] };

  const host = await startWireHost(line);

  await host.send('north 7');

  expect({ impacts: line.impacts, attempts: line.attempts.length }).toStrictEqual({
    impacts: [undefined, undefined, { text: 'north 7', office: 'north' }],
    attempts: 1,
  });
});

test.each([
  ['an attempt', { outcome: 'abandoned' }, 0],
  ['an answer to a question before an attempt', { outcome: 'abandoned' }, 0],
  ['the end of an attempt that is out', { outcome: 'abandoned', mayHaveGone: true }, 0],
  ['a probe', { outcome: 'abandoned', mayHaveGone: true }, 0],
  ['a probe after your answer', { outcome: 'abandoned', mayHaveGone: true }, 0],
  ['a look at work that goes on', { outcome: 'abandoned', mayHaveGone: true }, 0],
  ['your answer whether it went', { outcome: 'abandoned', mayHaveGone: true }, 1],
] as const)(
  'it sends nothing more, and looks at nothing more, once you forget a wire whose next step is %s',
  async (state, ended, looks) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    const begun = await ctx.seed[state](line);

    await ctx.events.forget(begun.host, begun.sent);
    await ctx.passThrough(begun.host);

    const settled = await ctx.readEnd(begun.host, line);

    expect(settled).toStrictEqual({
      sends: [ended],
      questions: [],
      attempts: 1,
      looks,
    });
  },
);

test.each([
  ['an attempt', 'missing', { outcome: 'abandoned' }, 0],
  ['an answer to a question before an attempt', 'missing', { outcome: 'abandoned' }, 0],
  ['the end of an attempt that is out', 'missing', { outcome: 'abandoned' }, 1],
  ['a probe', 'missing', { outcome: 'abandoned' }, 1],
  ['a probe after your answer', 'missing', { outcome: 'abandoned' }, 1],
  ['a look at work that goes on', 'missing', { outcome: 'abandoned', mayHaveGone: true }, 0],
] as const)(
  'it makes no further attempt after a stop of the work of a wire whose next step is %s, which a probe finds %s',
  async (state, found, ended, looks) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    const begun = await ctx.seed[state](line);

    line.look = ctx.office.finds({ kind: found });

    await ctx.events.stop(begun.host);
    await ctx.passThrough(begun.host);

    const settled = await ctx.readEnd(begun.host, line);

    expect(settled).toStrictEqual({
      sends: [ended],
      questions: [],
      attempts: 1,
      looks,
    });
  },
);

test('it keeps the question whether a wire went open after a stop, and sends it once more when you say so', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['your answer whether it went'](line);

  await ctx.events.stop(begun.host);

  const questions = await begun.host.readQuestions();

  line.attempt = () => Promise.resolve('receipt-2');

  begun.host.advance(1);

  await begun.host.answer('retry');

  expect({
    asked: questions.map((question) => question.reason.kind),
    ...(await ctx.readEnd(begun.host, line)),
  }).toStrictEqual({
    asked: ['unknown-send'],
    sends: [{ outcome: 'done' }],
    questions: [],
    attempts: 2,
    looks: 1,
  });
});

test.each([
  ['restart', 'an attempt', 2, 0],
  ['restart', 'the end of an attempt that is out', 1, 1],
  ['restart', 'a probe', 1, 1],
  ['restart', 'a probe after your answer', 1, 1],
  ['restart', 'a look at work that goes on', 1, 1],
  ['crash', 'an attempt', 2, 0],
  ['crash', 'the end of an attempt that is out', 1, 1],
  ['crash', 'a probe', 1, 1],
  ['crash', 'a probe after your answer', 1, 1],
  ['crash', 'a look at work that goes on', 1, 1],
] as const)(
  'it goes on after a %s with a wire whose next step is %s',
  async (event, state, attempts, looks) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    const begun = await ctx.seed[state](line);

    line.attempt = () => Promise.resolve('receipt-2');
    line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

    await ctx.events[event](begun.host);
    await ctx.passThrough(begun.host);

    const settled = await ctx.readEnd(begun.host, line);

    expect(settled).toStrictEqual({
      sends: [{ outcome: 'done' }],
      questions: [],
      attempts,
      looks,
    });
  },
);

test.each([
  {
    event: 'restart',
    state: 'an answer to a question before an attempt',
    end: { questions: ['ruling'], sends: [{ outcome: 'pending' }], attempts: 1, looks: 0 },
  },
  {
    event: 'restart',
    state: 'your answer whether it went',
    end: { questions: ['unknown-send'], sends: [{ outcome: 'unknown' }], attempts: 1, looks: 1 },
  },
  {
    event: 'crash',
    state: 'an answer to a question before an attempt',
    end: { questions: ['ruling'], sends: [{ outcome: 'pending' }], attempts: 1, looks: 0 },
  },
  {
    event: 'crash',
    state: 'your answer whether it went',
    end: { questions: ['unknown-send'], sends: [{ outcome: 'unknown' }], attempts: 1, looks: 1 },
  },
] as const)(
  'it keeps the question open after a $event for a wire whose next step is $state',
  async (row) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    const begun = await ctx.seed[row.state](line);

    await ctx.events[row.event](begun.host);
    await ctx.passThrough(begun.host);

    const settled = await ctx.readEnd(begun.host, line);

    expect(settled).toStrictEqual({
      ...row.end,
      questions: [...row.end.questions],
      sends: [...row.end.sends],
    });
  },
);

test.each([
  ['an attempt', 'unknown'],
  ['an answer to a question before an attempt', 'unknown'],
  ['the end of an attempt that is out', 'unknown'],
  ['a probe', 'unknown'],
  ['a probe after your answer', 'unknown'],
  ['a look at work that goes on', 'pending'],
  ['your answer whether it went', 'unknown'],
] as const)(
  'it waits for you after a restore, then probes a wire first whose next step was %s',
  async (state, waiting) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    const begun = await ctx.seed[state](line);

    const looksBefore = line.looks.length;

    line.attempt = () => Promise.resolve('receipt-2');
    line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

    await begun.host.restore();
    await ctx.passThrough(begun.host);

    const held = await ctx.readEnd(begun.host, line);

    await begun.host.resume();
    await ctx.passThrough(begun.host);

    expect({ held, resumed: await ctx.readEnd(begun.host, line) }).toStrictEqual({
      held: {
        sends: [{ outcome: waiting }],
        questions: [],
        attempts: 1,
        looks: looksBefore,
      },
      resumed: {
        sends: [{ outcome: 'done' }],
        questions: [],
        attempts: 1,
        looks: looksBefore + 1,
      },
    });
  },
);

test('it sends to one office while nine wires wait on another that is silent, and ends each at its limit', async () => {
  const ctx = setupTest();

  const line = ctx.buildLine({
    whenUnknown: 'fail',
    lane: (wire) => ({ name: wire.office, atOnce: 4 }),
  });

  const host = await startWireHost(line);

  line.attempt = (wire) => (wire.office === 'north' ? ctx.office.silent() : Promise.resolve('r-1'));

  for (let wire = 0; wire < 9; wire += 1) {
    await host.send(`north ${wire}`);
  }

  const south = await host.send('south 1', { office: 'south', waitMs: 1000 });

  const outAtFirst = line.attempts.length;

  await host.pass(60_000);

  const atLimit = await host.readSends();

  await host.pass(5000);

  // Four go at once, so the ninth starts once two rounds have ended.
  await host.pass(60_000);
  await host.pass(5000);
  await host.pass(60_000);
  await host.pass(5000);

  expect({
    south: south.kind,
    outAtFirst,
    atLimit: atLimit.filter((send) => send.outcome === 'failed').length,
    attempts: line.attempts.length,
    sends: await host.readSends(),
  }).toStrictEqual({
    south: 'sent',
    outAtFirst: 5,
    atLimit: 0,
    attempts: 10,
    sends: [
      ...Array.from({ length: 9 }, () => ({ outcome: 'failed', mayHaveGone: true }) as const),
      { outcome: 'done' },
    ],
  });
});

test('it probes a wire once the time it settles in has passed since its attempt ended, and not before', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ settlesWithinMs: 20_000 });

  line.attempt = ctx.office.unanswered;
  line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(60_000);

  const looks: number[] = [];

  // The attempt ends five seconds after its limit, however soon its code heard of it.
  for (const waitMs of [0, 5000, 19_999, 1]) {
    await host.pass(waitMs);

    looks.push(line.looks.length);
  }

  expect(looks).toStrictEqual([0, 0, 0, 1]);
});

test('it fails a wire that five probes proved missing, asks nothing, and never says that it may have gone', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  line.attempt = ctx.office.lost;
  line.look = ctx.office.finds({ kind: 'missing' });

  const host = await startWireHost(line);

  await host.send('north 7');

  for (let probe = 0; probe < 5; probe += 1) {
    await host.pass(60_000);
    await host.pass(1_800_000);
  }

  expect({ ...(await ctx.readEnd(host, line)), keys: new Set(line.attempts).size }).toStrictEqual({
    sends: [{ outcome: 'failed' }],
    questions: [],
    attempts: 5,
    looks: 5,
    keys: 1,
  });
});

test.each([
  'an attempt',
  'an answer to a question before an attempt',
  'the end of an attempt that is out',
  'a probe',
  'a look at work that goes on',
] as const)(
  'it never attempts a payment again after a restore, when its next step was %s',
  async (state) => {
    const ctx = setupTest();
    const line = ctx.buildLine({ whenUnknown: 'fail', settlesWithinMs: 0, timeLimitMs: 360_000 });

    const begun = await ctx.seed[state](line);

    line.attempt = () => Promise.resolve('receipt-2');

    line.look = (wire) => {
      const found = wire.isRestored ? 'unknown' : 'missing';

      return Promise.resolve({ kind: found });
    };

    await begun.host.restore();
    await begun.host.resume();

    for (let wait = 0; wait < 6; wait += 1) {
      await begun.host.pass(1_800_000);
    }

    const end = await ctx.readEnd(begun.host, line);

    expect({ sends: end.sends, questions: end.questions, attempts: end.attempts }).toStrictEqual({
      sends: [{ outcome: 'failed', mayHaveGone: true }],
      questions: [],
      attempts: 1,
    });
  },
);

test('it fails a payment that got no answer as one that may have gone, asks nothing, and tells its feature', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ whenUnknown: 'fail', settlesWithinMs: 0 });

  line.attempt = ctx.office.lost;
  line.look = ctx.office.finds({ kind: 'unknown' });

  const host = await startWireHost(line);

  await host.send('north 7');
  await ctx.passThrough(host);

  expect({ ...(await ctx.readEnd(host, line)), ended: line.ended }).toStrictEqual({
    sends: [{ outcome: 'failed', mayHaveGone: true }],
    questions: [],
    attempts: 1,
    looks: 1,
    ended: [{ kind: 'failed', reason: 'it got no answer', mayHaveGone: true }],
  });
});

test('it fails a read that got no answer, and asks nobody, when the plan says so', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ changesData: false });

  line.attempt = ctx.office.lost;

  const host = await startWireHost(line, { whenUnknown: { read: 'fail', change: 'ask' } });

  await host.send('north 7');
  await ctx.passThrough(host);

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'failed', mayHaveGone: true }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test.each([
  ['a plain refusal, which gives it a new key', ['busy', 'busy'], 3],
  ['a lost attempt, and a refusal after it, which keep its key', ['lost', 'busy'], 1],
] as const)('it goes again after %s', async (_name, meets, keys) => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'with-key', windowMs: 86_400_000 } });
  const answers = [...meets];

  line.attempt = () => {
    const next = answers.shift();

    return next === undefined ? Promise.resolve('receipt-1') : ctx.office[next]();
  };

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(30_000);
  await host.pass(120_000);

  expect({
    sends: await host.readSends(),
    attempts: line.attempts.length,
    keys: new Set(line.attempts).size,
  }).toStrictEqual({ sends: [{ outcome: 'done' }], attempts: 3, keys });
});

test('it sends nothing again after a restore when only a key could tell', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'with-key', windowMs: 86_400_000 } });

  line.attempt = ctx.office.busy;

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.restore();
  await host.resume();
  await ctx.passThrough(host);

  const [question] = await host.readQuestions();

  expect({ attempts: line.attempts.length, reason: question?.reason }).toMatchObject({
    attempts: 1,
    reason: { kind: 'unknown-send', why: 'restored', probes: [] },
  });
});

test('it never reads a refusal after a lost attempt as not sent', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'repeatable' }, whenUnknown: 'fail' });

  line.attempt = (wire) =>
    wire.attempt === 1
      ? ctx.office.lost()
      : Promise.reject(new SendRefusedError('the office has closed', { changed: 'nothing' }));

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(30_000);

  expect({ sends: await host.readSends(), ended: line.ended }).toStrictEqual({
    sends: [{ outcome: 'failed', mayHaveGone: true }],
    ended: [{ kind: 'failed', reason: 'the office has closed', mayHaveGone: true }],
  });
});

test('it ends a wire at once on a refusal that may have changed something, with its words', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ whenUnknown: 'ask' });

  line.attempt = () =>
    Promise.reject(new SendRefusedError('north: the hose came off', { changed: 'unknown' }));

  line.look = ctx.office.finds({ kind: 'missing' });

  const host = await startWireHost(line);
  const result = await host.send('north 7', { waitMs: 1000 });

  await ctx.passThrough(host);

  expect({ result, ...(await ctx.readEnd(host, line)) }).toStrictEqual({
    result: expect.objectContaining({
      kind: 'sent',
      outcome: { kind: 'failed', reason: 'north: the hose came off', mayHaveGone: true },
    }),
    sends: [{ outcome: 'failed', mayHaveGone: true }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test.each([
  { found: { kind: 'landed', sent: 'receipt-1' } },
  { found: { kind: 'missing' } },
] as const)(
  'it settles a wire that asked you midway once you answer, and never asks whether it went, when its probe finds it $found.kind',
  async (row) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    line.attempt = ctx.office.askingAfter;
    line.look = ctx.office.finds(row.found);

    const host = await startWireHost(line);

    await host.send('north 7');

    line.attempt = () => Promise.resolve('receipt-2');

    await host.answer('approve');
    await ctx.passThrough(host);

    const settled = await ctx.readEnd(host, line);

    expect({
      sends: settled.sends,
      questions: settled.questions,
      looks: settled.looks,
    }).toStrictEqual({
      sends: [{ outcome: 'done' }],
      questions: [],
      looks: 1,
    });
  },
);

test.each([
  { retry: { kind: 'never' }, found: { kind: 'unknown' }, looks: 1, attemptsAtAnswer: 1 },
  { retry: { kind: 'never' }, found: { kind: 'missing' }, looks: 1, attemptsAtAnswer: 1 },
  { retry: { kind: 'never' }, found: null, looks: 0, attemptsAtAnswer: 2 },
  {
    retry: { kind: 'with-key', windowMs: 1000 },
    found: { kind: 'unknown' },
    looks: 1,
    attemptsAtAnswer: 1,
  },
  {
    retry: { kind: 'with-key', windowMs: 1000 },
    found: { kind: 'missing' },
    looks: 1,
    attemptsAtAnswer: 1,
  },
  { retry: { kind: 'with-key', windowMs: 1000 }, found: null, looks: 0, attemptsAtAnswer: 2 },
  { retry: { kind: 'repeatable' }, found: { kind: 'unknown' }, looks: 1, attemptsAtAnswer: 1 },
  { retry: { kind: 'repeatable' }, found: { kind: 'missing' }, looks: 1, attemptsAtAnswer: 1 },
  { retry: { kind: 'repeatable' }, found: null, looks: 0, attemptsAtAnswer: 2 },
] as const)(
  'it goes on once, with your answer and the same key, with a wire that asked you midway, with the rule $retry.kind, when its probe finds $found',
  async (row) => {
    const ctx = setupTest();
    const line = ctx.buildLine({ retry: row.retry });
    const given: unknown[] = [];

    line.attempt = ctx.office.askingAfter;
    line.look = ctx.office.keeps(row.found);

    const host = await startWireHost(line);

    await host.send('north 7');
    await host.pass(5000);

    line.attempt = (wire) => {
      given.push(wire.given);

      return Promise.resolve('receipt-2');
    };

    await host.answer('approve', { street: 'Fern Row' });

    const attemptsAtAnswer = line.attempts.length;

    await host.pass(55_000);

    const settled = await ctx.readEnd(host, line);

    expect({
      ...settled,
      attemptsAtAnswer,
      given,
      keys: new Set(line.attempts).size,
    }).toStrictEqual({
      sends: [{ outcome: 'done' }],
      questions: [],
      attempts: 2,
      looks: row.looks,
      attemptsAtAnswer: row.attemptsAtAnswer,
      given: [{ street: 'Fern Row' }],
      keys: 1,
    });
  },
);

test.each([
  { kind: 'never' },
  { kind: 'with-key', windowMs: 86_400_000 },
  { kind: 'repeatable' },
] as const)(
  'it never sends a wire again that asked you midway and that its probe finds, with the rule %j',
  async (retry) => {
    const ctx = setupTest();
    const line = ctx.buildLine({ retry });

    const begun = await ctx.seed['a probe after your answer'](line);

    line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

    await ctx.passThrough(begun.host);

    const settled = await ctx.readEnd(begun.host, line);

    expect(settled).toStrictEqual({
      sends: [{ outcome: 'done' }],
      questions: [],
      attempts: 1,
      looks: 1,
    });
  },
);

test.each([
  { answeredAfterMs: 20_000, looks: [0, 0, 1] },
  { answeredAfterMs: 90_000, looks: [1, 1, 1] },
] satisfies { answeredAfterMs: number; looks: number[] }[])(
  'it probes a wire that asked you midway a minute after its attempt ended, or at once when you answer after $answeredAfterMs ms',
  async (row) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    line.attempt = ctx.office.askingAfter;
    line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

    const host = await startWireHost(line);

    await host.send('north 7');
    await host.pass(row.answeredAfterMs);
    await host.answer('approve');

    const looks: number[] = [line.looks.length];

    for (const waitMs of [39_999, 1]) {
      await host.pass(waitMs);

      looks.push(line.looks.length);
    }

    expect(looks).toStrictEqual(row.looks);
  },
);

test('it goes straight on, with no look, once you answer a wire that asked before it changed anything', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['an answer to a question before an attempt'](line);

  line.attempt = () => Promise.resolve('receipt-2');

  await begun.host.answer('approve');

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'done' }],
    questions: [],
    attempts: 2,
    looks: 0,
  });
});

test('it goes straight on when a wire you sent again asks before it changed anything', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['your answer whether it went'](line);

  line.attempt = ctx.office.asking;

  // The attempt starts a while after your word, as a pause makes it.
  await begun.host.pause();
  await begun.host.answer('retry');
  await begun.host.pass(1000);
  await begun.host.resume();

  line.attempt = () => Promise.resolve('receipt-3');

  await begun.host.answer('approve');

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'done' }],
    questions: [],
    attempts: 3,
    looks: 1,
  });
});

test('it goes straight on once you answer again, when the attempt after your answer asked before it changed anything', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['a probe after your answer'](line);

  line.attempt = ctx.office.asking;

  await begun.host.pass(60_000);

  line.attempt = () => Promise.resolve('receipt-3');

  await begun.host.pass(1000);
  await begun.host.answer('approve');

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'done' }],
    questions: [],
    attempts: 3,
    looks: 1,
  });
});

test('it tries a wire again with your answer, and looks once, when the office refuses the attempt after it', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['a probe after your answer'](line);

  line.attempt = ctx.office.busy;

  await begun.host.pass(60_000);

  line.attempt = () => Promise.resolve('receipt-3');

  await begun.host.pass(30_000);

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'done' }],
    questions: [],
    attempts: 3,
    looks: 1,
  });
});

test('it asks you, and never sends a wire again, when its probe finds it after your answer and nixie cannot record that', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['a probe after your answer'](line);

  line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

  line.ended.push = () => {
    throw new Error('the book is full');
  };

  await ctx.passThrough(begun.host);

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'unknown' }],
    questions: ['unknown-send'],
    attempts: 1,
    looks: 1,
  });
});

test('it lets your answer start one attempt only, and asks whether it went once that one is lost', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['a probe after your answer'](line);

  line.attempt = ctx.office.lost;

  await ctx.passThrough(begun.host);
  await ctx.passThrough(begun.host);

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'unknown' }],
    questions: ['unknown-send'],
    attempts: 2,
    looks: 2,
  });
});

test('it asks whether a wire went after a restore, when nobody can tell what became of your answer', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['a probe after your answer'](line);

  await begun.host.restore();
  await begun.host.resume();
  await ctx.passThrough(begun.host);

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'unknown' }],
    questions: ['unknown-send'],
    attempts: 1,
    looks: 1,
  });
});

test.each([
  ['restart', { outcome: 'done' }, 2, [{ street: 'Fern Row' }]],
  ['crash', { outcome: 'done' }, 2, [{ street: 'Fern Row' }]],
  ['pause', { outcome: 'done' }, 2, [{ street: 'Fern Row' }]],
  ['stop', { outcome: 'abandoned', mayHaveGone: true }, 1, []],
  ['forget', { outcome: 'abandoned', mayHaveGone: true }, 1, []],
] as const)(
  'it keeps your answer for the next attempt, or gives the wire up, after a %s between its probe and that attempt',
  async (event, end, attempts, answers) => {
    const ctx = setupTest();
    const line = ctx.buildLine();
    const rules = { areBroken: false };
    const given: unknown[] = [];

    line.attempt = ctx.office.askingAfter;
    line.look = ctx.office.finds({ kind: 'unknown' });

    const host = await startWireHost(line, {
      policy: (_wired, input) =>
        rules.areBroken && input.check.kind === 'attempt'
          ? Promise.reject(new Error('the rules are out'))
          : Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } }),
    });

    const sent = await host.send('north 7', { job: 'j-1' });

    await host.answer('approve', { street: 'Fern Row' });

    line.attempt = (wire) => {
      given.push(wire.given);

      return Promise.resolve('receipt-2');
    };

    // The probe goes, and the attempt after it waits for the rules.
    rules.areBroken = true;

    await host.pass(60_000);

    const looks = line.looks.length;

    await ctx.events[event](host, sent);

    rules.areBroken = false;

    await ctx.passThrough(host);
    await host.resume();

    const settled = await ctx.readEnd(host, line);

    expect({ ...settled, looksBefore: looks, given }).toStrictEqual({
      sends: [end],
      questions: [],
      attempts,
      looks: 1,
      looksBefore: 1,
      given: [...answers],
    });
  },
);

test('it refuses a write of an attempt past its limit', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ whenUnknown: 'fail' });
  const late = Promise.withResolvers<string>();

  line.attempt = async (wire) => {
    const cut = await Promise.allSettled([waitForAbort(wire.signal)]);
    const noted = await Promise.allSettled([wire.note()]);

    late.resolve(`${cut[0].status}, ${String(noted[0].status === 'rejected' && noted[0].reason)}`);

    return 'receipt-1';
  };

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(60_000);
  await host.pass(5000);

  expect({ late: await late.promise, sends: await host.readSends() }).toStrictEqual({
    late: 'rejected, Error: a send attempt of wire used the store after it ended',
    sends: [{ outcome: 'failed', mayHaveGone: true }],
  });
});

test('it settles two alike wires, of which one arrived, as one done and one unknown', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ foundID: (sent) => sent });

  line.attempt = ctx.office.lost;
  line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.send('north 7');
  await host.pass(60_000);

  const sends = await host.readSends();
  const questions = await host.readQuestions();

  expect({
    sends: sends.map((send) => send.outcome),
    reasons: questions.map((question) => question.reason),
  }).toMatchObject({
    sends: ['done', 'unknown'],
    reasons: [
      {
        kind: 'unknown-send',
        why: 'probe-unknown',
        probes: [{ found: 'unknown', atMs: 60_000 }],
      },
    ],
  });
});

test('it says on the card why nixie cannot tell, and when each check found what', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();
  const found: ProbeResult<string>[] = [{ kind: 'missing' }, { kind: 'unknown' }];

  line.attempt = ctx.office.lost;
  line.look = () => Promise.resolve(found.shift() ?? { kind: 'unknown' });

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(60_000);
  await host.pass(30_000);
  await host.pass(60_000);

  const [question] = await host.readQuestions();

  expect(question?.reason).toStrictEqual({
    kind: 'unknown-send',
    sendID: expect.any(String),
    attempts: 2,
    why: 'probe-unknown',
    probes: [
      { found: 'missing', atMs: 60_000 },
      { found: 'unknown', atMs: 150_000 },
    ],
  });
});

test.each([
  ['goes once its feature is back in time', 50_000, 2, { outcome: 'done' }],
  ['ends too late once its feature is back', 200_000, 1, { outcome: 'failed', tooLate: true }],
] as const)(
  'it %s, when nixie started without the feature',
  async (_name, awayMs, attempts, end) => {
    const ctx = setupTest();
    const line = ctx.buildLine({ startBeforeMs: (_wire, times) => times.queuedAtMs + 100_000 });

    const begun = await ctx.seed['an attempt'](line);

    line.attempt = () => Promise.resolve('receipt-2');

    await begun.host.restart([]);
    await begun.host.pass(awayMs);
    await begun.host.restart();

    const settled = await ctx.readEnd(begun.host, line);

    expect(settled).toStrictEqual({
      sends: [end],
      questions: [],
      attempts,
      looks: 0,
    });
  },
);

test('it sends an approved wire no more once its time passed during a pause, and says so', async () => {
  const ctx = setupTest();

  const line = ctx.buildLine({
    startBeforeMs: (_wire, times) => (times.approvedAtMs ?? times.queuedAtMs) + 100_000,
  });

  const host = await startWireHost(line, {
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.check.kind === 'new' && input.operation === 'wire.send' ? 'ask' : 'allow',
        reason: { text: 'as set', credits: [] },
      }),
  });

  await host.send('north 7');
  await host.pause();
  await host.pass(10_000);
  await host.answer('approve');
  await host.pass(100_001);
  await host.resume();

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'failed', tooLate: true }],
    questions: [],
    attempts: 0,
    looks: 0,
  });
});

test('it starts no attempt whose last moment passes while the rules are read', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ startBeforeMs: (_wire, times) => times.queuedAtMs + 31_000 });
  const rules = { read: () => {} };

  line.attempt = ctx.office.busy;

  const host = await startWireHost(line, {
    policy: (_wired, input) => {
      if (input.check.kind === 'attempt') {
        rules.read();
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
    },
  });

  await host.send('north 7');

  rules.read = () => {
    host.advance(1100);
  };

  await host.pass(30_000);

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'failed', tooLate: true }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test('it ends a wire too late, with its question, while the question waits for you', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ startBeforeMs: (_wire, times) => times.queuedAtMs + 100_000 });

  const begun = await ctx.seed['an answer to a question before an attempt'](line);

  await begun.host.pass(100_001);

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'failed', tooLate: true }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test('it leaves out "Send it again" from the question whether a wire went, once its time has passed', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ startBeforeMs: (_wire, times) => times.queuedAtMs + 50_000 });

  const begun = await ctx.seed['your answer whether it went'](line);
  const [question] = await begun.host.readQuestions();

  expect(question?.choices.map((choice) => choice.label)).toStrictEqual(['It happened', 'Drop it']);
});

test.each<[string, WireTerms]>([
  [
    'last moment',
    {
      startBeforeMs: (wire) => {
        invariant(wire.text !== 'north 7', 'no such street');

        return null;
      },
    },
  ],
  [
    'number of tries',
    {
      tries: (wire) => {
        invariant(wire.text !== 'north 7', 'no such street');

        return 5;
      },
    },
  ],
])(
  'it keeps a wire waiting, and shows why, while it cannot work out its %s, and sends the others',
  async (_name, terms) => {
    const ctx = setupTest();
    const line = ctx.buildLine(terms);

    const host = await startWireHost(line);

    await host.send('north 7');
    await host.send('north 8');
    await host.pass(30_000);
    await host.pass(120_000);

    const status = await host.readStatus();

    expect({ sends: await host.readSends(), failing: status.failing }).toStrictEqual({
      sends: [{ outcome: 'pending' }, { outcome: 'done' }],
      failing: [expect.objectContaining({ reason: expect.stringContaining('no such street') })],
    });
  },
);

test('it sends a wire in the lane of its feature when its own lane throws', async () => {
  const ctx = setupTest();

  const line = ctx.buildLine({
    lane: () => {
      throw new Error('no such lane');
    },
  });

  const host = await startWireHost(line);

  await host.send('north 7');

  const settled = await host.readSends();

  expect(settled).toStrictEqual([{ outcome: 'done' }]);
});

test.each([
  { title: 'looks at the wire', state: 'a probe', waiting: 'unknown', looks: 1, attempts: 1 },
  {
    title: 'looks at the wire that you answered',
    state: 'a probe after your answer',
    waiting: 'unknown',
    looks: 1,
    attempts: 1,
  },
  {
    title: 'starts the next attempt',
    state: 'an attempt',
    waiting: 'pending',
    looks: 0,
    attempts: 2,
  },
] as const)('it waits through a pause, then $title once you resume', async (row) => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed[row.state](line);

  line.attempt = () => Promise.resolve('receipt-2');
  line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

  await begun.host.pause();
  await ctx.passThrough(begun.host);

  const held = await ctx.readEnd(begun.host, line);

  await begun.host.resume();

  expect({ held, resumed: await ctx.readEnd(begun.host, line) }).toStrictEqual({
    held: { sends: [{ outcome: row.waiting }], questions: [], attempts: 1, looks: 0 },
    resumed: {
      sends: [{ outcome: 'done' }],
      questions: [],
      attempts: row.attempts,
      looks: row.looks,
    },
  });
});

test('it answers a caller at once with the pause that holds the wire', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const host = await startWireHost(line);

  await host.pause();

  const sent = await host.send('north 7', { waitMs: 600_000 });

  expect(sent).toMatchObject({ kind: 'sending', heldBy: [{ reason: 'kernel.paused' }] });
});

test('it answers a waiting caller once a pause begins that holds the wire', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const host = await startWireHost(line);

  line.attempt = ctx.office.busy;

  const sending = host.send('north 7', { waitMs: 600_000 });

  await host.pass(0);
  await host.pause();

  const sent = await sending;

  expect(sent).toMatchObject({
    kind: 'sending',
    heldBy: [{ reason: 'kernel.paused' }],
  });
});

test('it sends during a pause what the user must hear, and not after a restore', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ runsWhileHeld: true });

  const host = await startWireHost(line);

  await host.pause();
  await host.send('north 7');

  const paused = await host.readSends();

  line.attempt = ctx.office.busy;

  await host.send('north 8');
  await host.restore();
  await ctx.passThrough(host);

  expect({
    paused,
    restored: await host.readSends(),
    attempts: line.attempts.length,
  }).toStrictEqual({
    paused: [{ outcome: 'done' }],
    restored: [{ outcome: 'done' }, { outcome: 'unknown' }],
    attempts: 2,
  });
});

test('it keeps one wire, under one key, for a request that comes twice', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'repeatable' } });

  line.attempt = ctx.office.lost;

  const host = await startWireHost(line);

  await host.send('north 7', { once: 'call-1' });
  await host.pass(30_000);

  line.attempt = () => Promise.resolve('receipt-1');

  await host.send('north 7', { once: 'call-1' });
  await host.pass(120_000);

  expect({
    sends: await host.readSends(),
    attempts: line.attempts.length,
    keys: new Set(line.attempts).size,
  }).toStrictEqual({ sends: [{ outcome: 'done' }], attempts: 3, keys: 1 });
});

test('it asks again after 30 seconds, then 2, 8 and 30 minutes, about work of which nobody hears, and gives up at the fifth look', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'repeatable' }, whenUnknown: 'fail' });

  const begun = await ctx.seed['a look at work that goes on'](line);

  const looks: number[] = [];

  for (const waitMs of [60_000, 30_000, 120_000, 480_000, 1_800_000]) {
    await begun.host.pass(waitMs);

    looks.push(line.looks.length);
  }

  expect({
    looks,
    sends: await begun.host.readSends(),
    attempts: line.attempts.length,
  }).toStrictEqual({
    looks: [1, 2, 3, 4, 5],
    sends: [{ outcome: 'failed', mayHaveGone: true }],
    attempts: 1,
  });
});

test('it rolls back a feature forget while the send owner is absent and allows it once only the tool is gone', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const host = await startWireHost(line);

  const kit = defineFeature<object>()({
    name: 'desk',
    subjects: { note: { shortIDPrefix: 'dnt', forget: 'plain' } },
    migrations: [],
  });

  const removeInput = z.object({ actionID: z.string() });

  const desk = kit.feature({
    projections: [
      kit.projection({
        name: 'notes',
        version: 1,
        kinds: ['desk.noted'],
        reset: () => Promise.resolve(),
        apply: () => Promise.resolve(),
        forget: () => Promise.resolve(),
      }),
    ],
    operations: {
      'desk.remove': kit.operation({
        description: 'Forgets the wire.',
        input: removeInput,
        output: z.null(),
        impact: () => ({
          changesData: true,
          undoable: false,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Forget the wire', fields: [] }),
        apply: async (tx, input) => {
          await tx.append({ kind: 'desk.noted', subject: tx.newSubject('desk.note') });
          await tx.forget({ type: 'kernel.action', id: input.actionID });

          return done(null);
        },
      }),
    },
  });

  await host.restart([buildTestWire(line), desk]);

  const sent = await host.sendFromDesk();

  invariant('actionID' in sent, sent.kind);

  await host.restart([desk]);

  const absent = await host.removeWire(sent.actionID);

  const wire = defineFeature<object>()({
    name: 'wire',
    subjects: { job: { shortIDPrefix: 'job', forget: 'plain' } },
    migrations: [],
  });

  await host.restart([desk, wire.feature({ operations: {} })]);

  const disconnected = await host.removeWire(sent.actionID);

  expect({ absent, disconnected }).toMatchObject({
    absent: {
      result: {
        kind: 'failed',
        reason: `Install the wire feature again, then retry forgetting kernel.action ${sent.actionID}.`,
      },
      started: 'present',
      notes: 0,
    },
    disconnected: { result: { kind: 'done' }, started: 'erased', notes: 1 },
  });
});

test('it waits for the sending feature to return before forgetting the action', async () => {
  const ctx = setupTest();

  const host = await startWireHost(ctx.buildLine());
  const sent = await host.send('west 3');

  invariant('actionID' in sent, sent.kind);

  await host.restart([]);

  const absent = await host.forget(sent.actionID);

  await host.restart();

  const restored = await host.forget(sent.actionID);

  expect([absent, restored]).toMatchObject([
    { kind: 'refused', refusal: { code: 'never-forgotten', endedBy: 'wire' } },
    { kind: 'done' },
  ]);
});

test('it gives the wire its late receipt but keeps no copy for the forgotten action', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();
  const receipt = Promise.withResolvers<string>();

  const host = await startWireHost(line);

  line.attempt = () => receipt.promise;

  const sent = await host.send('north 7');

  await ctx.events.forget(host, sent);

  receipt.resolve('received at north 7');

  await host.pass(0);

  const kept = await host.readOutcomeTexts();

  expect({ ended: line.ended, kept }).toStrictEqual({
    ended: [{ kind: 'done', sent: 'received at north 7', confirmedBy: null }],
    kept: [{ sent: null }],
  });
});

test('it hides the late failure reason after the sending action was forgotten', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();
  const refusal = Promise.withResolvers<string>();

  const host = await startWireHost(line);

  line.attempt = () => refusal.promise;

  const sent = await host.send('north 7');

  await ctx.events.forget(host, sent);

  refusal.reject(new SendRefusedError('north 7 has no street', { changed: 'nothing' }));

  await host.pass(0);

  expect({ sends: await host.readSends(), kept: await host.readOutcomeTexts() }).toStrictEqual({
    sends: [{ outcome: 'failed' }],
    kept: [{ reason: 'The reason was erased with the action.' }],
  });
});

test.each([
  ['an attempt', { outcome: 'done' }, 2, []],
  ['a probe', { outcome: 'unknown' }, 1, ['unknown-send']],
  ['the end of an attempt that is out', { outcome: 'unknown' }, 1, ['unknown-send']],
  ['your answer whether it went', { outcome: 'unknown' }, 1, ['unknown-send']],
] as const)(
  'it goes on with a wire whose next step was %s after a start that rebuilds the sends, and asks when nobody can tell',
  async (state, end, attempts, questions) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    const begun = await ctx.seed[state](line);

    line.attempt = () => Promise.resolve('receipt-2');

    await begun.host.restartRebuilt();
    await ctx.passThrough(begun.host);

    const ended = await ctx.readEnd(begun.host, line);

    expect({
      sends: ended.sends,
      attempts: ended.attempts,
      questions: ended.questions,
    }).toStrictEqual({
      sends: [end],
      attempts,
      questions: [...questions],
    });
  },
);

test('it ends a wire that a rule refuses before an attempt, and says whether it may have gone', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'repeatable' } });

  line.attempt = ctx.office.lost;

  const host = await startWireHost(line, {
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.check.kind === 'attempt' && line.attempts.length > 0 ? 'deny' : 'allow',
        reason: { text: 'no wires at night', credits: [] },
      }),
  });

  await host.send('north 7');
  await host.pass(30_000);

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'abandoned', mayHaveGone: true }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test('it refuses a write that waited for the store until after the limit of its attempt', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ whenUnknown: 'fail' });
  const begun = Promise.withResolvers<undefined>();
  const write = Promise.withResolvers<undefined>();
  const noted = Promise.withResolvers<string>();

  line.attempt = async (wire) => {
    begun.resolve(undefined);

    await write.promise;

    const [note] = await Promise.allSettled([wire.note()]);

    noted.resolve(note.status);

    return 'receipt-1';
  };

  const host = await startWireHost(line);

  await host.send('north 7');

  await begun.promise;

  const release = await host.holdStore();

  write.resolve(undefined);

  await host.pass(60_000);

  await release();

  await host.pass(5000);

  expect({
    noted: await noted.promise,
    kept: await host.countNotes(),
    sends: await host.readSends(),
  }).toStrictEqual({
    noted: 'rejected',
    kept: 0,
    sends: [{ outcome: 'failed', mayHaveGone: true }],
  });
});

test('it never begins a read that waited for the store until after the limit of its attempt', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ whenUnknown: 'fail' });
  const begun = Promise.withResolvers<undefined>();
  const read = Promise.withResolvers<undefined>();
  const ended = Promise.withResolvers<string>();
  const inside: string[] = [];

  line.attempt = async (wire) => {
    begun.resolve(undefined);

    await read.promise;

    const [checked] = await Promise.allSettled([
      wire.check(() => {
        inside.push('read');
      }),
    ]);

    ended.resolve(checked.status);

    return 'receipt-1';
  };

  const host = await startWireHost(line);

  await host.send('north 7');

  await begun.promise;

  const release = await host.holdStore();

  read.resolve(undefined);

  await host.pass(60_000);

  await release();

  await host.pass(5000);

  expect({ ended: await ended.promise, inside }).toStrictEqual({ ended: 'rejected', inside: [] });
});

test('it sends four wires at once to one office when its feature names no lane', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  line.attempt = ctx.office.unanswered;

  const host = await startWireHost(line);

  await host.send('north 1');
  await host.send('north 2');
  await host.send('north 3');
  await host.send('north 4');
  await host.send('north 5');

  expect(line.attempts).toHaveLength(4);
});

test('it starts no attempt when a pause begins while the rules are read', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();
  const asked = Promise.withResolvers<undefined>();
  const rules = Promise.withResolvers<undefined>();

  const host = await startWireHost(line, {
    policy: async (_wired, input) => {
      if (input.check.kind === 'attempt') {
        asked.resolve(undefined);

        await rules.promise;
      }

      return { kind: 'allow', reason: { text: 'fine', credits: [] } };
    },
  });

  await host.send('north 7');

  await asked.promise;

  await host.pause();

  rules.resolve(undefined);

  await host.pass(30_000);

  const held = await ctx.readEnd(host, line);

  await host.resume();
  await host.pass(120_000);

  expect({ held, resumed: await ctx.readEnd(host, line) }).toStrictEqual({
    held: { sends: [{ outcome: 'pending' }], questions: [], attempts: 0, looks: 0 },
    resumed: { sends: [{ outcome: 'done' }], questions: [], attempts: 1, looks: 0 },
  });
});

test.each([1, 3])('it gives up on a refused wire that says to try it %d times', async (tries) => {
  const ctx = setupTest();
  const line = ctx.buildLine({ tries: () => tries });

  line.attempt = ctx.office.busy;

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(30_000);
  await host.pass(120_000);
  await host.pass(480_000);

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'failed' }],
    questions: [],
    attempts: tries,
    looks: 0,
  });
});

test('it sends nothing again when the window of its key closes while the rules are read', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine({ retry: { kind: 'with-key', windowMs: 31_000 } });
  const rules = { read: () => {} };

  line.attempt = ctx.office.lost;

  const host = await startWireHost(line, {
    policy: (_wired, input) => {
      if (input.check.kind === 'attempt') {
        rules.read();
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'fine', credits: [] } });
    },
  });

  await host.send('north 7');

  rules.read = () => {
    host.advance(1100);
  };

  await host.pass(30_000);

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'unknown' }],
    questions: ['unknown-send'],
    attempts: 1,
    looks: 0,
  });
});

test('it ends a wire too late when its last attempt never arrived and its time has passed', async () => {
  const ctx = setupTest();

  const line = ctx.buildLine({
    tries: () => 1,
    startBeforeMs: (_wire, times) => times.queuedAtMs + 50_000,
  });

  line.attempt = ctx.office.lost;
  line.look = ctx.office.finds({ kind: 'missing' });

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pass(60_000);

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'failed', tooLate: true }],
    questions: [],
    attempts: 1,
    looks: 1,
  });
});

test('it gives up a wire of stopped work when its last attempt never arrived', async () => {
  const ctx = setupTest();

  const line = ctx.buildLine({
    tries: () => 1,
    startBeforeMs: (_wire, times) => {
      invariant(times.startedAtMs === null, 'the time is known only before the first attempt');

      return null;
    },
  });

  const begun = await ctx.seed['a probe'](line);

  line.look = ctx.office.finds({ kind: 'missing' });

  await ctx.events.stop(begun.host);
  await begun.host.pass(60_000);

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'abandoned' }],
    questions: [],
    attempts: 1,
    looks: 1,
  });
});

test.each([
  ['asking', 'fails', { outcome: 'failed' }, []],
  ['askingAfter', 'asks whether it went', { outcome: 'unknown' }, ['unknown-send']],
] as const)(
  'it closes the question of a wire whose operation has gone (%s), and %s',
  async (meets, _name, end, questions) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    line.attempt = ctx.office[meets];

    const host = await startWireHost(line);

    await host.send('north 7');
    await host.restartWithoutWire();

    const settled = await ctx.readEnd(host, line);

    expect(settled).toStrictEqual({
      sends: [end],
      questions: [...questions],
      attempts: 1,
      looks: 0,
    });
  },
);

test.each([
  ['a probe proves missing', 'missing', { kind: 'never' }, 1],
  ['nobody can find, though a repeat does no harm', 'unknown', { kind: 'repeatable' }, 1],
  ['has no probe, though a repeat does no harm', null, { kind: 'repeatable' }, 0],
] as const)(
  'it keeps a wire that was never tried waiting for its paused job after a restore, when it is one that %s',
  async (_name, found, retry, looks) => {
    const ctx = setupTest();
    const line = ctx.buildLine({ retry });

    line.look = ctx.office.keeps(found && { kind: found });

    const host = await startWireHost(line);

    await host.pause();
    await host.send('north 7', { job: 'j-1' });
    await host.pauseJob('j-1');
    await host.restore();
    await host.resume();
    await ctx.passThrough(host);

    const held = await ctx.readEnd(host, line);

    await host.resumeJob('j-1');
    await ctx.passThrough(host);

    expect({ held, resumed: await ctx.readEnd(host, line) }).toStrictEqual({
      held: { sends: [{ outcome: 'pending' }], questions: [], attempts: 0, looks },
      resumed: { sends: [{ outcome: 'done' }], questions: [], attempts: 1, looks },
    });
  },
);

test('it sends a wire that a restored copy never tried on your word, though its job is paused', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const host = await startWireHost(line);

  await host.pause();
  await host.send('north 7', { job: 'j-1' });
  await host.pauseJob('j-1');
  await host.restore();
  await host.resume();
  await ctx.passThrough(host);
  await host.answer('retry');

  const settled = await ctx.readEnd(host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'done' }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test('it looks at nothing when a hold on all of nixie begins just before the look', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['a probe'](line);
  const release = await begun.host.holdStore();

  // The worker reads what is due, then the hold commits, then the worker reads the wire.
  await begun.host.pass(60_000);

  const holding = begun.host.markRestored();

  await release();
  await holding;

  await begun.host.pass(0);

  expect(line.looks).toStrictEqual([]);
});

test('it records the answer of a wire that was out when a pause began', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();
  const answer = Promise.withResolvers<string>();

  line.attempt = () => answer.promise;

  const host = await startWireHost(line);

  await host.send('north 7');
  await host.pause();

  answer.resolve('receipt-1');

  await host.pass(0);

  const sends = await host.readSends();

  expect(sends).toStrictEqual([{ outcome: 'done' }]);
});

test('it sends a wire again on your word only once a pause ends', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['your answer whether it went'](line);

  line.attempt = () => Promise.resolve('receipt-2');

  await begun.host.pause();
  await begun.host.answer('retry');
  await begun.host.restart();
  await begun.host.pass(60_000);

  const held = await ctx.readEnd(begun.host, line);

  await begun.host.resume();

  expect({
    held,
    resumed: await begun.host.readSends(),
    attempts: line.attempts.length,
  }).toStrictEqual({
    held: {
      sends: [{ outcome: 'unknown' }],
      questions: ['unknown-send'],
      attempts: 1,
      looks: 1,
    },
    resumed: [{ outcome: 'done' }],
    attempts: 2,
  });
});

test('it sends a wire no more when its work is stopped after the word that a pause holds', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['your answer whether it went'](line);

  await begun.host.pause();
  await begun.host.answer('retry');
  await begun.host.pass(1000);
  await ctx.events.stop(begun.host);
  await begun.host.resume();

  const settled = await ctx.readEnd(begun.host, line);

  expect(settled).toStrictEqual({
    sends: [{ outcome: 'abandoned', mayHaveGone: true }],
    questions: [],
    attempts: 1,
    looks: 1,
  });
});

test.each([
  ['happened', { outcome: 'done' }],
  ['drop', { outcome: 'abandoned', mayHaveGone: true }],
] as const)('it keeps your word "%s" on a wire until a pause ends', async (choice, end) => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const begun = await ctx.seed['your answer whether it went'](line);

  await begun.host.pause();
  await begun.host.answer(choice);

  const held = await ctx.readEnd(begun.host, line);

  await begun.host.resume();

  const resumed = await ctx.readEnd(begun.host, line);

  expect({ held, resumed }).toStrictEqual({
    held: { sends: [{ outcome: 'unknown' }], questions: ['unknown-send'], attempts: 1, looks: 1 },
    resumed: { sends: [end], questions: [], attempts: 1, looks: 1 },
  });
});

test('it fails an unreadable queued wire without claiming the user forgot it', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const host = await startWireHost(line);

  await host.pause();
  await host.send('west');
  await host.damageIntent();
  await host.resume();

  const sends = await host.readSends();

  expect({ sends, attempts: line.attempts }).toMatchObject({
    sends: [{ outcome: 'failed' }],
    attempts: [],
  });
});

test('it abandons the outstanding send of a forgotten action when a copy is restored', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  line.attempt = ctx.office.silent;
  line.look = ctx.office.finds({ kind: 'landed', sent: 'receipt-1' });

  const host = await startWireHost(line);
  const sent = await host.send('north');

  invariant(sent.kind === 'sending', sent.kind);

  const id = sent.actionID;

  const forgotten = await host.forget(id);
  const before = await host.readCopiedAction(id);
  const pending = await host.readSends();

  await host.restore();
  await host.resume();
  await ctx.passThrough(host);
  await host.restartRebuilt();

  const rebuilt = await host.readCopiedAction(id);
  const end = await ctx.readEnd(host, line);

  expect(forgotten.kind).toBe('done');
  expect(before).toStrictEqual({ state: 'failed', result: 'erased', erased: true });
  expect(pending).toStrictEqual([{ outcome: 'pending' }]);
  expect(rebuilt).toStrictEqual(before);

  expect(end).toStrictEqual({
    sends: [{ outcome: 'abandoned', mayHaveGone: true }],
    questions: [],
    attempts: 1,
    looks: 0,
  });
});

test('it keeps a forgotten approval withdrawn after restore and replay', async () => {
  const ctx = setupTest();

  const host = await startWireHost(ctx.buildLine(), {
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.operation === 'wire.send' ? 'ask' : 'allow',
        reason: { text: 'check first', credits: [] },
      }),
  });

  const asked = await host.send('north');

  invariant(asked.kind === 'asked', asked.kind);

  await host.forget(asked.actionID);
  await host.restore();

  const restored = await host.readCopiedAction(asked.actionID);
  const questions = await host.readQuestions();

  await host.restartRebuilt();

  const rebuilt = await host.readCopiedAction(asked.actionID);

  expect(restored).toStrictEqual({ state: 'withdrawn', result: 'erased', erased: true });
  expect(rebuilt).toStrictEqual(restored);
  expect(questions).toStrictEqual([]);
});

test('it closes a forgotten queued send and never sends it on resume', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  const host = await startWireHost(line);

  await host.pause();

  const queued = await host.send('west');

  invariant(queued.kind === 'sending', queued.kind);

  await host.forget(queued.actionID);
  await host.restore();
  await host.resume();
  await host.restartRebuilt();

  const restored = await host.readCopiedAction(queued.actionID);
  const sends = await host.readSends();

  expect(restored).toStrictEqual({ state: 'sent', result: 'erased', erased: true });
  expect(sends).toMatchObject([{ outcome: 'abandoned' }]);
  expect(line.attempts).toHaveLength(0);
});

test.each(['worker', 'requester'] as const)(
  'it can settle an uncertain send after retiring its %s but cannot probe or resend it',
  async (retired) => {
    const ctx = setupTest();
    const line = ctx.buildLine();

    line.attempt = ctx.office.lost;
    line.look = ctx.office.finds({ kind: 'unknown' });

    const ports = createKernelPorts();

    const host = await startTestHost({
      features: [buildTestWire(line)],
      ports,
      actors: [
        { id: 'desk', label: 'Desk' },
        { id: 'worker', label: 'Courier' },
        { id: 'requester', label: 'Shop' },
      ],
      workers: 'running',
    });

    const worker = host.host.capability({ id: 'worker', label: 'Courier' }, ['wire.send'], {
      work: { caller: 'send', requesterID: 'requester', audience: ['desk'] },
    });

    const sent = await worker.act(
      'wire.send',
      { text: 'Put out the flag', office: 'north' },
      { waitForOutcomeMs: 0 },
    );

    invariant(sent.kind === 'sending');

    await waitForQuiet();

    await host.host.writePorts((wired) => ports.retireActor(wired, retired));

    host.clock.advance(65_000);

    await waitForQuiet();

    const desk = host.capability();

    const questions = await desk.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done');

    const [question] = questions.value;

    invariant(question?.description.kind === 'drawn');

    const answer = {
      questionID: question.id,
      seenDescriptionVersion: question.description.version,
    };

    await desk.act('kernel.answer', { ...answer, choice: 'retry' });
    await desk.act('kernel.answer', { ...answer, choice: 'happened' });

    await waitForQuiet();

    const after = await desk.act('kernel.questions', { state: 'open' });

    expect({
      looks: line.looks.length,
      attempts: line.attempts.length,
      choices: question.choices.map((choice) => choice.choice),
      after: after.kind === 'done' && after.value,
    }).toStrictEqual({ looks: 0, attempts: 1, choices: ['happened', 'drop'], after: [] });
  },
);

test('it asks what became of a send without contacting the service after a narrower grant', async () => {
  const ctx = setupTest();
  const line = ctx.buildLine();

  line.attempt = ctx.office.lost;
  line.look = ctx.office.finds({ kind: 'unknown' });

  const wire = buildTestWire(line);
  let grantID = 'before';

  const host = await startTestHost({
    features: [wire],
    findGrant: (id) =>
      id === 'worker' ? { subject: { type: 'wire.job', id: grantID }, label: 'Courier' } : null,
    actors: [
      { id: 'desk', label: 'Desk' },
      { id: 'worker', label: 'Courier' },
    ],
    workers: 'running',
  });

  const worker = host.host.capability({ id: 'worker', label: 'Courier' }, ['wire.send']);

  const sent = await worker.act(
    'wire.send',
    { text: 'Open the lock', office: 'north' },
    { waitForOutcomeMs: 0 },
  );

  invariant(sent.kind === 'sending');

  await waitForQuiet();

  await host.write(wire, async (tx) => {
    await tx.stopCause({ type: 'wire.job', id: grantID });

    tx.afterCommit(() => {
      grantID = 'after';
    });
  });

  host.clock.advance(65_000);

  await waitForQuiet();

  const questions = await host.capability().act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done');

  expect({
    looks: line.looks.length,
    attempts: line.attempts.length,
    choices: questions.value[0]?.choices.map((choice) => choice.choice),
  }).toStrictEqual({ looks: 0, attempts: 1, choices: ['happened', 'drop'] });
});
