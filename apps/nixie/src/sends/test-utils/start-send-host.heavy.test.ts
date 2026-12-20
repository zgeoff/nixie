import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

function setupTest() {
  const questionSchema = z.object({
    reason: z.string(),
    send_id: z.string().nullable(),
    choices: z.array(z.string()),
  });

  const sendStateSchema = z.object({
    send: z.object({
      send_id: z.string(),
      action_id: z.string(),
      state: z.string(),
      attempts: z.number(),
      unknown_streak: z.number(),
      next_attempt_at_ms: z.number().nullable(),
    }),
    questions: z.array(questionSchema),
    recorded: z.number(),
    repeat: z.looseObject({ kind: z.string() }).optional(),
  });

  const folder = mkdtempSync(join(tmpdir(), 'nixie-sends-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-send-child.ts');
  const requests: { key: string | null; text: string }[] = [];

  // The code each request carried, which the user filled in when the service asked.
  const codes: unknown[] = [];
  const probes: string[] = [];

  const landedKeys = new Set<string>();

  const arrivals: { count: number; resolve: () => void }[] = [];
  const holds: { point: string; resolve: () => void }[] = [];

  // How many notes the service had when the process said where it was.
  const requestsAtHold = new Map<string, number>();

  // How the service treats each note it gets, by its position: a null status holds the request open,
  // as a service that never answers before nixie dies, and lands says whether the note was kept.
  // The first is held and lost unless a test says otherwise; every later one is kept and answered.
  const responses: ServiceResponse[] = [{ status: null, lands: false }];
  const probeStatus: { value: number | null } = { value: null };

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const answerRequest = async (request: Request): Promise<Response> => {
    const key = request.headers.get('idempotency-key');

    const path = new URL(request.url).pathname;

    // The process says where it waits to be killed.
    if (path.startsWith('/holds/')) {
      requestsAtHold.set(path.slice('/holds/'.length), requests.length);

      for (const held of holds.filter((waiting) => path === `/holds/${waiting.point}`)) {
        held.resolve();
      }

      return new Response(null, { status: 204 });
    }

    if (request.method === 'GET') {
      const probedKey = new URL(request.url).pathname.split('/').at(-1) ?? '';
      const found = landedKeys.has(probedKey) ? 200 : 404;

      probes.push(probedKey);

      return new Response(null, { status: probeStatus.value ?? found });
    }

    const json: unknown = await request.json();

    const body = z.object({ text: z.string(), code: z.json() }).parse(json);
    const response = responses[requests.length] ?? { status: 200, lands: true };

    requests.push({ key, text: body.text });
    codes.push(body.code);

    if (response.lands && key !== null) {
      landedKeys.add(key);
    }

    for (const arrival of arrivals.filter((waiting) => requests.length >= waiting.count)) {
      arrival.resolve();
    }

    if (response.status === null) {
      return new Promise<Response>(() => {});
    }

    await response.answersAfter;

    return new Response(null, { status: response.status });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const spawnChild = (mode: string, atMs: number, options: SendOptions, hold = 'none') => {
    const child = Bun.spawn(
      [
        'bun',
        childPath,
        mode,
        dataPath,
        server.url.href,
        String(atMs),
        JSON.stringify(options.retry),
        options.probe === true ? 'probe' : 'none',
        hold,
      ],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  const requestArrived = (count: number) => {
    const arrived = Promise.withResolvers<undefined>();

    arrivals.push({
      count,
      resolve: () => {
        arrived.resolve(undefined);
      },
    });

    if (requests.length >= count) {
      arrived.resolve(undefined);
    }

    return arrived.promise;
  };

  const killAtRequest = async (child: ReturnType<typeof spawnChild>, count: number) => {
    await requestArrived(count);

    child.kill('SIGKILL');

    return child.exited;
  };

  const killAtHold = async (child: ReturnType<typeof spawnChild>, point: string) => {
    const held = Promise.withResolvers<undefined>();

    holds.push({
      point,
      resolve: () => {
        held.resolve(undefined);
      },
    });

    await held.promise;

    child.kill('SIGKILL');

    return child.exited;
  };

  const readSettled = async (child: ReturnType<typeof spawnChild>) => {
    const output = await new Response(child.stdout).text();

    const exitCode = await child.exited;

    const parsed: unknown = JSON.parse(output);

    return { exitCode, ...sendStateSchema.parse(parsed) };
  };

  const heldAt = (point: string) => {
    const held = Promise.withResolvers<undefined>();

    holds.push({
      point,
      resolve: () => {
        held.resolve(undefined);
      },
    });

    return held.promise;
  };

  return {
    requests,
    codes,
    probes,
    requestsAtHold,
    heldAt,
    respondTo: (position: number, response: ServiceResponse) => {
      responses[position] = response;
    },
    answerProbesWith: (status: number) => {
      probeStatus.value = status;
    },

    // Starts nixie, posts one note, and kills the process once the note's request reaches the
    // service, before any answer.
    postThenKill: (options: SendOptions) => killAtRequest(spawnChild('act', 0, options), 1),

    // Starts nixie, posts one note, and kills the process where it holds: before, once the action
    // committed and before the claim; after, once the service answered and before the outcome
    // commits.
    postThenKillAt: (point: 'before' | 'after', options: SendOptions) =>
      killAtHold(spawnChild('act', 0, options, point), point),

    // Starts nixie, pauses it, posts one note, and kills the process once the post returns.
    pausedPostThenKill: async (options: SendOptions) => {
      const child = spawnChild('paused-act', 0, options);

      await child.stdout.getReader().read();

      child.kill('SIGKILL');

      return child.exited;
    },

    // Starts nixie again, still paused, then resumes it and reads the send once it settles.
    unpauseAt: (atMs: number, options: SendOptions) =>
      readSettled(spawnChild('unpause', atMs, options)),

    // Starts nixie, posts one note, pauses nixie once its attempt is under way, and reads the send
    // once it settles.
    pauseMidAttempt: (options: SendOptions) => readSettled(spawnChild('pause-mid', 0, options)),

    // Starts nixie, posts one note, and reads the send once it settles.
    postAndSettle: (options: SendOptions) => readSettled(spawnChild('post', 0, options)),

    // Starts nixie again, fills in the code the service asked for, and kills the process once the
    // service has this many requests.
    answerThenKill: (atMs: number, options: SendOptions, count: number) =>
      killAtRequest(spawnChild('answer', atMs, options), count),

    // Starts nixie again at a later time, and kills it once the service has this many requests.
    restartThenKill: (atMs: number, options: SendOptions, count: number) =>
      killAtRequest(spawnChild('resume', atMs, options), count),

    // Starts nixie again on the same file at a later time, and reads the send once it settles.
    restartAt: (atMs: number, options: SendOptions) =>
      readSettled(spawnChild('resume', atMs, options)),

    // Starts nixie again at a later time, posts the note again under its key once the send settles,
    // and reads the send with what the repeat answered.
    restartAndRepeatAt: (atMs: number, options: SendOptions) =>
      readSettled(spawnChild('repeat', atMs, options)),
  };
}

interface ServiceResponse {
  readonly status: number | null;
  readonly lands: boolean;

  // The service answers only once this settles.
  readonly answersAfter?: Promise<undefined>;
}

interface SendOptions {
  readonly retry: Record<string, unknown>;
  readonly probe?: boolean;
}

test('it marks a send a kill cut off as unknown, due again only after the retry delay', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'repeatable' } };

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAt(1000, options);

  expect({ restarted, requests: ctx.requests.length }).toStrictEqual({
    restarted: {
      exitCode: 0,
      send: {
        send_id: expect.any(String),
        action_id: expect.any(String),
        state: 'queued',
        attempts: 1,
        unknown_streak: 1,
        next_attempt_at_ms: 31_000,
      },
      questions: [],
      recorded: 0,
    },
    requests: 1,
  });
});

test('it sends a killed repeatable send again under the same key once the retry delay has passed', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'repeatable' } };

  await ctx.postThenKill(options);
  await ctx.restartAt(1000, options);

  const restarted = await ctx.restartAt(31_000, options);

  expect({ state: restarted.send.state, requests: ctx.requests }).toStrictEqual({
    state: 'done',
    requests: [
      { key: `${restarted.send.action_id}.0`, text: 'north' },
      { key: `${restarted.send.action_id}.0`, text: 'north' },
    ],
  });
});

test('it retries a killed with-key send under the same key while the key window is open', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'with-key', windowMs: 60_000 } };

  await ctx.postThenKill(options);
  await ctx.restartAt(1000, options);

  const restarted = await ctx.restartAt(31_000, options);

  expect({ state: restarted.send.state, requests: ctx.requests }).toStrictEqual({
    state: 'done',
    requests: [
      { key: `${restarted.send.action_id}.0`, text: 'north' },
      { key: `${restarted.send.action_id}.0`, text: 'north' },
    ],
  });
});

test('it asks the owner, and sends nothing, when a killed with-key send restarts past its key window', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'with-key', windowMs: 60_000 } };

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAt(70_000, options);

  expect({ restarted, requests: ctx.requests.length }).toStrictEqual({
    restarted: {
      exitCode: 0,
      send: {
        send_id: expect.any(String),
        action_id: expect.any(String),
        state: 'unknown',
        attempts: 1,
        unknown_streak: 1,
        next_attempt_at_ms: null,
      },
      questions: [
        {
          reason: 'unknown-send',
          send_id: restarted.send.send_id,
          choices: ['retry', 'happened', 'drop'],
        },
      ],
      recorded: 0,
    },
    requests: 1,
  });
});

test('it asks the owner, and sends nothing, when nixie stays down past the key window after scheduling the retry', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'with-key', windowMs: 60_000 } };

  await ctx.postThenKill(options);
  await ctx.restartAt(1000, options);

  const restarted = await ctx.restartAt(70_000, options);

  expect({ restarted, requests: ctx.requests.length }).toStrictEqual({
    restarted: {
      exitCode: 0,
      send: {
        send_id: expect.any(String),
        action_id: expect.any(String),
        state: 'unknown',
        attempts: 1,
        unknown_streak: 1,
        next_attempt_at_ms: null,
      },
      questions: [
        {
          reason: 'unknown-send',
          send_id: restarted.send.send_id,
          choices: ['retry', 'happened', 'drop'],
        },
      ],
      recorded: 0,
    },
    requests: 1,
  });
});

test('it asks the owner, and sends nothing, when a killed send that never retries restarts', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAt(1000, options);

  expect({ restarted, requests: ctx.requests.length }).toStrictEqual({
    restarted: {
      exitCode: 0,
      send: {
        send_id: expect.any(String),
        action_id: expect.any(String),
        state: 'unknown',
        attempts: 1,
        unknown_streak: 1,
        next_attempt_at_ms: null,
      },
      questions: [
        {
          reason: 'unknown-send',
          send_id: restarted.send.send_id,
          choices: ['retry', 'happened', 'drop'],
        },
      ],
      recorded: 0,
    },
    requests: 1,
  });
});

test('it asks the owner at the third unknown in a row, after three kills, and sends nothing more', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'repeatable' } };

  ctx.respondTo(1, { status: null, lands: false });
  ctx.respondTo(2, { status: null, lands: false });

  await ctx.postThenKill(options);
  await ctx.restartAt(1000, options);
  await ctx.restartThenKill(31_000, options, 2);
  await ctx.restartAt(32_000, options);
  await ctx.restartThenKill(152_000, options, 3);

  const restarted = await ctx.restartAt(153_000, options);

  expect({ restarted, requests: ctx.requests.length }).toStrictEqual({
    restarted: {
      exitCode: 0,
      send: {
        send_id: expect.any(String),
        action_id: expect.any(String),
        state: 'unknown',
        attempts: 3,
        unknown_streak: 3,
        next_attempt_at_ms: null,
      },
      questions: [
        {
          reason: 'unknown-send',
          send_id: restarted.send.send_id,
          choices: ['retry', 'happened', 'drop'],
        },
      ],
      recorded: 0,
    },
    requests: 3,
  });
});

test('it records a killed send done, with no second request, when the probe finds it landed', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' }, probe: true };

  ctx.respondTo(0, { status: null, lands: true });

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAt(60_000, options);

  expect({
    state: restarted.send.state,
    requests: ctx.requests.length,
    probes: ctx.probes,
  }).toStrictEqual({ state: 'done', requests: 1, probes: [`${restarted.send.action_id}.0`] });
});

test('it sends a killed send once more under the same key when the probe finds it missing', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' }, probe: true };

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAt(60_000, options);

  expect({
    state: restarted.send.state,
    requests: ctx.requests,
    probes: ctx.probes,
  }).toStrictEqual({
    state: 'done',
    requests: [
      { key: `${restarted.send.action_id}.0`, text: 'north' },
      { key: `${restarted.send.action_id}.0`, text: 'north' },
    ],
    probes: [`${restarted.send.action_id}.0`],
  });
});

test('it asks the owner, and sends nothing, when the probe of a killed send cannot tell', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' }, probe: true };

  ctx.answerProbesWith(503);

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAt(60_000, options);

  expect({ restarted, requests: ctx.requests.length }).toStrictEqual({
    restarted: {
      exitCode: 0,
      send: {
        send_id: expect.any(String),
        action_id: expect.any(String),
        state: 'unknown',
        attempts: 1,
        unknown_streak: 1,
        next_attempt_at_ms: null,
      },
      questions: [
        {
          reason: 'unknown-send',
          send_id: restarted.send.send_id,
          choices: ['retry', 'happened', 'drop'],
        },
      ],
      recorded: 0,
    },
    requests: 1,
  });
});

test('it sends a note once when a kill comes after the action commits and before the claim', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  ctx.respondTo(0, { status: 200, lands: true });

  await ctx.postThenKillAt('before', options);

  const killedRequests = ctx.requests.length;

  const restarted = await ctx.restartAt(1000, options);

  expect({
    killedRequests,
    state: restarted.send.state,
    requests: ctx.requests.length,
    recorded: restarted.recorded,
  }).toStrictEqual({ killedRequests: 0, state: 'done', requests: 1, recorded: 1 });
});

test('it records the answer once, after sending again under the same key, when a kill comes before a repeatable outcome commits', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'repeatable' } };

  ctx.respondTo(0, { status: 200, lands: true });

  await ctx.postThenKillAt('after', options);

  const cut = await ctx.restartAt(1000, options);
  const restarted = await ctx.restartAt(cut.send.next_attempt_at_ms ?? 0, options);

  expect({
    cut: [cut.send.state, cut.recorded],
    state: restarted.send.state,
    requests: ctx.requests,
    recorded: restarted.recorded,
  }).toStrictEqual({
    cut: ['queued', 0],
    state: 'done',
    requests: [
      { key: `${restarted.send.action_id}.0`, text: 'north' },
      { key: `${restarted.send.action_id}.0`, text: 'north' },
    ],
    recorded: 1,
  });
});

test('it leaves the outcome unknown, and asks, when a kill comes before the outcome of a send that never retries commits', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  ctx.respondTo(0, { status: 200, lands: true });

  await ctx.postThenKillAt('after', options);

  const restarted = await ctx.restartAt(1000, options);

  expect({
    state: restarted.send.state,
    questions: restarted.questions.map((question) => question.reason),
    requests: ctx.requests.length,
    recorded: restarted.recorded,
  }).toStrictEqual({ state: 'unknown', questions: ['unknown-send'], requests: 1, recorded: 0 });
});

test('it records the answer once, with no second request, when a kill comes before the outcome commits and the probe finds the note', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' }, probe: true };

  ctx.respondTo(0, { status: 200, lands: true });

  await ctx.postThenKillAt('after', options);

  const restarted = await ctx.restartAt(60_000, options);

  expect({
    state: restarted.send.state,
    requests: ctx.requests.length,
    recorded: restarted.recorded,
  }).toStrictEqual({ state: 'done', requests: 1, recorded: 1 });
});

test('it hands the code you filled in to the attempt after a kill cut the one you approved', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'repeatable' } };

  ctx.respondTo(0, { status: 428, lands: false });
  ctx.respondTo(1, { status: null, lands: false });

  const asked = await ctx.postAndSettle(options);

  await ctx.answerThenKill(1000, options, 2);

  const cut = await ctx.restartAt(2000, options);
  const restarted = await ctx.restartAt(cut.send.next_attempt_at_ms ?? 0, options);

  expect({
    asked: asked.questions.map((question) => question.choices),
    state: restarted.send.state,
    codes: ctx.codes,
  }).toStrictEqual({
    asked: [['approve', 'reject']],
    state: 'done',
    codes: [null, '4521', '4521'],
  });
});

test('it answers a repeat of the key with the sent result, and sends nothing more, after a kill between the commit and the claim', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  ctx.respondTo(0, { status: 200, lands: true });

  await ctx.postThenKillAt('before', options);

  const restarted = await ctx.restartAndRepeatAt(1000, options);

  expect({ repeat: restarted.repeat, requests: ctx.requests.length }).toStrictEqual({
    repeat: {
      kind: 'sent',
      actionID: restarted.send.action_id,
      outcome: { kind: 'done', sent: null, confirmedBy: null },
      sources: [{ type: 'post.record', id: expect.any(String) }],
    },
    requests: 1,
  });
});

test('it answers a repeat of the key with the sent result after a killed repeatable send went again under the same key', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'repeatable' } };

  await ctx.postThenKill(options);
  await ctx.restartAt(1000, options);

  const restarted = await ctx.restartAndRepeatAt(31_000, options);

  expect({
    repeat: restarted.repeat,
    keys: new Set(ctx.requests.map((request) => request.key)).size,
    requests: ctx.requests.length,
  }).toStrictEqual({
    repeat: {
      kind: 'sent',
      actionID: restarted.send.action_id,
      outcome: { kind: 'done', sent: null, confirmedBy: null },
      sources: [{ type: 'post.record', id: expect.any(String) }],
    },
    keys: 1,
    requests: 2,
  });
});

test('it answers a repeat of the key with the sent result when the probe of a killed send finds it landed', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' }, probe: true };

  ctx.respondTo(0, { status: null, lands: true });

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAndRepeatAt(60_000, options);

  expect({ repeat: restarted.repeat, requests: ctx.requests.length }).toStrictEqual({
    repeat: {
      kind: 'sent',
      actionID: restarted.send.action_id,
      outcome: expect.objectContaining({ kind: 'done' }),
      sources: [{ type: 'post.record', id: expect.any(String) }],
    },
    requests: 1,
  });
});

test('it answers a repeat of the key with an unknown outcome, and sends nothing more, after a kill cut a send that never retries', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  await ctx.postThenKill(options);

  const restarted = await ctx.restartAndRepeatAt(1000, options);

  expect({ repeat: restarted.repeat, requests: ctx.requests.length }).toStrictEqual({
    repeat: {
      kind: 'sent',
      actionID: restarted.send.action_id,
      outcome: { kind: 'unknown', attempts: 1 },
      sources: [],
    },
    requests: 1,
  });
});

test('it starts no attempt while nixie is paused, across a kill, and sends once under the same key after the resume', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  ctx.respondTo(0, { status: 200, lands: true });

  await ctx.pausedPostThenKill(options);

  const restarted = await ctx.unpauseAt(1000, options);

  expect({
    beforeResume: ctx.requestsAtHold.get('resuming'),
    state: restarted.send.state,
    requests: ctx.requests,
  }).toStrictEqual({
    beforeResume: 0,
    state: 'done',
    requests: [{ key: `${restarted.send.action_id}.0`, text: 'north' }],
  });
});

test('it lets an attempt under way run on when nixie is paused', async () => {
  const ctx = setupTest();
  const options = { retry: { kind: 'never' } };

  ctx.respondTo(0, { status: 200, lands: true, answersAfter: ctx.heldAt('paused') });

  const settled = await ctx.pauseMidAttempt(options);

  expect({ state: settled.send.state, recorded: settled.recorded }).toStrictEqual({
    state: 'done',
    recorded: 1,
  });
});
