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
      state: z.string(),
      attempts: z.number(),
      unknown_streak: z.number(),
      next_attempt_at_ms: z.number().nullable(),
    }),
    questions: z.array(questionSchema),
  });

  const folder = mkdtempSync(join(tmpdir(), 'nixie-sends-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-send-child.ts');
  const requests: { key: string | null; text: string }[] = [];
  const probes: string[] = [];

  const landedKeys = new Set<string>();

  const arrivals: { count: number; resolve: () => void }[] = [];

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

    if (request.method === 'GET') {
      const probedKey = new URL(request.url).pathname.split('/').at(-1) ?? '';
      const found = landedKeys.has(probedKey) ? 200 : 404;

      probes.push(probedKey);

      return new Response(null, { status: probeStatus.value ?? found });
    }

    const json: unknown = await request.json();

    const body = z.object({ text: z.string() }).parse(json);
    const response = responses[requests.length] ?? { status: 200, lands: true };

    requests.push({ key, text: body.text });

    if (response.lands && key !== null) {
      landedKeys.add(key);
    }

    for (const arrival of arrivals.filter((waiting) => requests.length >= waiting.count)) {
      arrival.resolve();
    }

    if (response.status === null) {
      return new Promise<Response>(() => {});
    }

    return new Response(null, { status: response.status });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const spawnChild = (mode: string, atMs: number, options: SendOptions) => {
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

  return {
    requests,
    probes,
    respondTo: (position: number, response: ServiceResponse) => {
      responses[position] = response;
    },
    answerProbesWith: (status: number) => {
      probeStatus.value = status;
    },

    // Starts nixie, posts one note, and kills the process once the note's request reaches the
    // service, before any answer.
    postThenKill: (options: SendOptions) => killAtRequest(spawnChild('act', 0, options), 1),

    // Starts nixie again at a later time, and kills it once the service has this many requests.
    restartThenKill: (atMs: number, options: SendOptions, count: number) =>
      killAtRequest(spawnChild('resume', atMs, options), count),

    // Starts nixie again on the same file at a later time, and reads the send once it settles.
    restartAt: async (atMs: number, options: SendOptions) => {
      const child = spawnChild('resume', atMs, options);

      const output = await new Response(child.stdout).text();

      const exitCode = await child.exited;

      const parsed: unknown = JSON.parse(output);

      return { exitCode, ...sendStateSchema.parse(parsed) };
    },
  };
}

interface ServiceResponse {
  readonly status: number | null;
  readonly lands: boolean;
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
        state: 'queued',
        attempts: 1,
        unknown_streak: 1,
        next_attempt_at_ms: 31_000,
      },
      questions: [],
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
      { key: restarted.send.send_id, text: 'north' },
      { key: restarted.send.send_id, text: 'north' },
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
      { key: restarted.send.send_id, text: 'north' },
      { key: restarted.send.send_id, text: 'north' },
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
  }).toStrictEqual({ state: 'done', requests: 1, probes: [restarted.send.send_id] });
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
      { key: restarted.send.send_id, text: 'north' },
      { key: restarted.send.send_id, text: 'north' },
    ],
    probes: [restarted.send.send_id],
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
    },
    requests: 1,
  });
});
