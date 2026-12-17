import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { collectPrinted } from './test-utils/collect-printed.ts';
import { parseJournalLine } from './test-utils/parse-journal-line.ts';
import type { JournalLine } from './test-utils/parse-journal-line.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-journal-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-journal-child.ts');
  const requests: { key: string | null; text: string }[] = [];
  const arrivals: { count: number; resolve: () => void }[] = [];

  // How the service treats each note it gets, by its position: a null status holds the request open,
  // as a service that never answers before nixie dies. Every note not listed is answered 200.
  const responses: (number | null)[] = [];

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const answerRequest = async (request: Request): Promise<Response> => {
    const json: unknown = await request.json();

    const body = z.object({ text: z.string() }).parse(json);
    const status = responses[requests.length] ?? 200;

    requests.push({ key: request.headers.get('idempotency-key'), text: body.text });

    for (const arrival of arrivals.filter((waiting) => requests.length >= waiting.count)) {
      arrival.resolve();
    }

    if (status === null) {
      return new Promise<Response>(() => {});
    }

    return new Response(null, { status });
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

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

  // Starts nixie as its own process at a time, runs the steps, and collects each line it prints.
  const spawnNixie = (atMs: number, retry: Retry, steps: readonly Step[]) => {
    const child = Bun.spawn(
      [
        'bun',
        childPath,
        dataPath,
        server.url.href,
        String(atMs),
        JSON.stringify(retry),
        JSON.stringify(steps),
      ],
      { stdout: 'pipe', stderr: 'inherit' },
    );

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    const lines: JournalLine[] = [];
    const lineWaiters: { count: number; resolve: () => void }[] = [];

    const reading = (async () => {
      let buffered = '';

      for await (const chunk of child.stdout.pipeThrough(new TextDecoderStream())) {
        buffered += chunk;

        const parts = buffered.split('\n');

        buffered = parts.pop() ?? '';

        for (const part of parts.filter((text) => text.trim() !== '')) {
          lines.push(parseJournalLine(part));
        }

        for (const waiting of lineWaiters.filter(
          (each) => collectPrinted(lines).results.length >= each.count,
        )) {
          waiting.resolve();
        }
      }
    })();

    const resultPrinted = (count: number) => {
      const printed = Promise.withResolvers<undefined>();

      lineWaiters.push({
        count,
        resolve: () => {
          printed.resolve(undefined);
        },
      });

      if (collectPrinted(lines).results.length >= count) {
        printed.resolve(undefined);
      }

      return printed.promise;
    };

    return { child, lines, reading, resultPrinted };
  };

  // Runs nixie to the end of its steps and returns what it printed.
  const runNixie = async (atMs: number, retry: Retry, steps: readonly Step[]) => {
    const spawned = spawnNixie(atMs, retry, steps);

    const exitCode = await spawned.child.exited;

    await spawned.reading;

    expect(exitCode).toBe(0);

    return collectPrinted(spawned.lines);
  };

  // Runs nixie until it has printed the given number of results and the service has the given
  // number of requests, then kills it with SIGKILL.
  const killNixieAfter = async (
    atMs: number,
    retry: Retry,
    steps: readonly Step[],
    counts: KillPoint,
  ) => {
    const spawned = spawnNixie(atMs, retry, [...steps, { kind: 'hold' }]);

    const reachKillPoint = async () => {
      await spawned.resultPrinted(counts.results);

      await requestArrived(counts.requests);

      return 'reached';
    };

    const readEarlyExit = async () => {
      const code = await spawned.child.exited;

      return `exited with ${code}`;
    };

    // A child that dies before the kill point fails the test at once, not at the lane's limit.
    const outcome = await Promise.race([reachKillPoint(), readEarlyExit()]);

    expect(outcome).toBe('reached');

    spawned.child.kill('SIGKILL');

    await spawned.child.exited;
    await spawned.reading;

    return collectPrinted(spawned.lines);
  };

  return {
    requests,
    holdRequest: (position: number) => {
      responses[position] = null;
    },
    runNixie,
    killNixieAfter,
  };
}

// Nixie is killed once it printed this many results and the service got this many requests.
interface KillPoint {
  readonly results: number;
  readonly requests: number;
}

type Retry = { readonly kind: 'never' } | { readonly kind: 'with-key'; readonly windowMs: number };

type Step =
  | {
      readonly kind: 'act';
      readonly operation: string;
      readonly input: unknown;
      readonly journal?: {
        readonly toolUseID: string;
        readonly operation: string;
        readonly count: number;
      };
    }
  | {
      readonly kind: 'answer';
      readonly questionID: string;
      readonly choice: string;
      readonly journal?: {
        readonly toolUseID: string;
        readonly operation: string;
        readonly count: number;
      };
      readonly background?: boolean;
    }
  | { readonly kind: 'settle' }
  | { readonly kind: 'rows' }
  | { readonly kind: 'hold' };

test('it replays a send that committed before nixie was killed as the same action at its current state, sending nothing new', async () => {
  const ctx = setupTest();
  const retry = { kind: 'with-key', windowMs: 3_600_000 } as const;
  const journal = { toolUseID: 'use-1', operation: 'post.deliver', count: 0 };

  const replay = {
    kind: 'act',
    operation: 'post.deliver',
    input: { text: 'north' },
    journal,
  } as const;

  ctx.holdRequest(0);

  const killed = await ctx.killNixieAfter(0, retry, [replay], { results: 1, requests: 1 });
  const pending = await ctx.runNixie(0, retry, [replay]);
  const settled = await ctx.runNixie(60_000, retry, [{ kind: 'settle' }, replay]);

  const actionID = z.string().parse(killed.results[0]?.actionID);
  const sendID = z.string().parse(killed.results[0]?.['sendID']);
  const key = z.string().parse(ctx.requests[0]?.key);

  expect({
    pending: pending.results,
    settled: settled.results,
    actions: settled.rows[0]?.actions.length,
    sends: settled.rows[0]?.sends.map((send) => ({ send_id: send.send_id, state: send.state })),
    keys: ctx.requests.map((request) => request.key),
  }).toStrictEqual({
    pending: [{ kind: 'sending', actionID, sendID, value: null, sources: [] }],
    settled: [
      {
        kind: 'sent',
        actionID,
        value: null,
        outcome: { kind: 'done', sent: null, confirmedBy: null },
        sources: [],
      },
    ],
    actions: 1,
    sends: [{ send_id: sendID, state: 'done' }],
    keys: [key, key],
  });
});

test('it makes two actions for two explicit sends with the same text in one script, and a third for a fresh script', async () => {
  const ctx = setupTest();

  const printed = await ctx.runNixie(0, { kind: 'never' }, [
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 0 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 1 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-2', operation: 'post.deliver', count: 0 },
    },
    { kind: 'settle' },
  ]);

  const actionIDs = printed.results.map((result) => result.actionID);

  expect({
    distinctActions: new Set(actionIDs).size,
    sends: printed.rows[0]?.sends.length,
    requests: ctx.requests.map((request) => request.text),
    keys: new Set(ctx.requests.map((request) => z.string().parse(request.key))).size,
  }).toStrictEqual({
    distinctActions: 3,
    sends: 3,
    requests: ['north', 'north', 'north'],
    keys: 3,
  });
});

test('it replays two explicit sends after a restart as their own two actions, sending nothing new', async () => {
  const ctx = setupTest();

  const steps = [
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 0 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 1 },
    },
    { kind: 'settle' },
  ] as const;

  const first = await ctx.runNixie(0, { kind: 'never' }, steps);
  const replayed = await ctx.runNixie(0, { kind: 'never' }, steps);

  expect({
    replayed: replayed.results.map((result) => ({ kind: result.kind, actionID: result.actionID })),
    actions: replayed.rows[0]?.actions.length,
    requests: ctx.requests.length,
  }).toStrictEqual({
    replayed: first.results.map((result) => ({ kind: 'sent', actionID: result.actionID })),
    actions: 2,
    requests: 2,
  });
});

test('it answers diverged for a journal key replayed with other input, and sends nothing', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.deliver', count: 0 };

  await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.deliver', input: { text: 'north' }, journal },
    { kind: 'settle' },
  ]);

  const replayed = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.deliver', input: { text: 'south' }, journal },
  ]);

  expect({
    replayed: replayed.results,
    actions: replayed.rows[0]?.actions.length,
    requests: ctx.requests.map((request) => request.text),
  }).toStrictEqual({
    replayed: [{ kind: 'diverged', key: journal }],
    actions: 1,
    requests: ['north'],
  });
});

test('it stops the replay of a read the owner forgot since, without reading again', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.read-note', count: 0 };

  const written = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.write-note', input: { text: 'pear' } },
  ]);

  const noteID = z.object({ noteID: z.string() }).parse(written.results[0]?.['value']).noteID;

  const read = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
    { kind: 'rows' },
    { kind: 'act', operation: 'post.forget-note', input: { noteID } },
  ]);

  const replayed = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
  ]);

  expect({
    readRecorded: read.rows[0]?.reads.map((row) => row.subject_type),
    replayed: replayed.results,
    prepared: replayed.prepared,
    readActions: replayed.rows[0]?.actions.filter((action) => action.operation === 'post.read-note')
      .length,
  }).toStrictEqual({
    readRecorded: ['post.note'],
    replayed: [
      {
        kind: 'failed',
        actionID: read.results[0]?.actionID,
        reason: 'a record this step read has since been forgotten, so the script stops here',
      },
    ],
    prepared: [],
    readActions: 1,
  });
});

test('it replays a completed read with its first result after the note changed, without reading again', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.read-note', count: 0 };

  const written = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.write-note', input: { text: 'pear' } },
  ]);

  const noteID = z.object({ noteID: z.string() }).parse(written.results[0]?.['value']).noteID;

  const read = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
    { kind: 'act', operation: 'post.edit-note', input: { noteID, text: 'plum' } },
  ]);

  const replayed = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.read-note', input: { noteID }, journal },
  ]);

  const fresh = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.read-note', input: { noteID } },
  ]);

  expect({
    first: { results: read.results.map((result) => result.kind), prepared: read.prepared },
    fresh: { values: fresh.results.map((result) => result['value']), prepared: fresh.prepared },
    replayed: replayed.results,
    prepared: replayed.prepared,
  }).toStrictEqual({
    first: { results: ['done', 'done'], prepared: [noteID] },
    fresh: { values: [{ text: 'plum' }], prepared: [noteID] },
    replayed: [
      {
        kind: 'done',
        actionID: read.results[0]?.actionID,
        value: { text: 'pear' },
        sources: expect.anything(),
      },
    ],
    prepared: [],
  });
});

test('it replays a held call the owner approved before nixie was killed as its approved result, asking nothing new', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.held', count: 0 };

  const asked = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.held', input: { text: 'north' }, journal },
  ]);

  const questionID = z.object({ questionID: z.string() }).parse(asked.results[0]).questionID;

  await ctx.killNixieAfter(
    1000,
    { kind: 'never' },
    [{ kind: 'answer', questionID, choice: 'approve' }],
    {
      results: 1,
      requests: 0,
    },
  );

  const replayed = await ctx.runNixie(2000, { kind: 'never' }, [
    { kind: 'act', operation: 'post.held', input: { text: 'north' }, journal },
  ]);

  expect({
    replayed: replayed.results,
    questions: replayed.rows[0]?.questions.map((question) => question.state),
  }).toStrictEqual({
    replayed: [
      { kind: 'done', actionID: asked.results[0]?.actionID, value: { text: 'north' }, sources: [] },
    ],
    questions: ['answered'],
  });
});

test('it replays a send whose attempt a kill cut with an unknown outcome, never done', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.deliver', count: 0 };

  ctx.holdRequest(0);

  const killed = await ctx.killNixieAfter(
    0,
    { kind: 'never' },
    [{ kind: 'act', operation: 'post.deliver', input: { text: 'north' }, journal }],
    { results: 1, requests: 1 },
  );

  const replayed = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'settle' },
    { kind: 'act', operation: 'post.deliver', input: { text: 'north' }, journal },
  ]);

  const actionID = z.string().parse(killed.results[0]?.actionID);

  expect({
    replayed: replayed.results.map((result) => ({ kind: result.kind, outcome: result['outcome'] })),
    questions: replayed.rows[0]?.questions.map((question) => ({
      action_id: question.action_id,
      reason: question.reason,
      state: question.state,
    })),
    notices: replayed.notices,
    requests: ctx.requests.length,
  }).toStrictEqual({
    replayed: [{ kind: 'sent', outcome: { kind: 'unknown', attempts: 1 } }],
    questions: [{ action_id: actionID, reason: 'unknown-send', state: 'open' }],
    notices: [{ actionID, result: 'sent', outcome: 'unknown' }],
    requests: 1,
  });
});

test('it replays a held call whose question expired on a started host as expired, refuses a later answer, and gives the outbox one notice', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'post.held', count: 0 };

  const asked = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.held', input: { text: 'north' }, journal },
  ]);

  const replayed = await ctx.runNixie(60_001, { kind: 'never' }, [
    { kind: 'settle' },
    { kind: 'act', operation: 'post.held', input: { text: 'north' }, journal },
  ]);

  const questionID = z.object({ questionID: z.string() }).parse(asked.results[0]).questionID;

  const later = await ctx.runNixie(120_000, { kind: 'never' }, [
    { kind: 'settle' },
    { kind: 'answer', questionID, choice: 'approve' },
  ]);

  const actionID = z.string().parse(asked.results[0]?.actionID);

  expect({
    replayed: replayed.results,
    notices: [...replayed.notices, ...later.notices],
    lateAnswer: later.results,
    questions: replayed.rows[0]?.questions.map((question) => ({
      state: question.state,
      expiry_source: question.expiry_source,
    })),
  }).toStrictEqual({
    replayed: [{ kind: 'expired', actionID, source: 'policy' }],
    notices: [{ actionID, result: 'expired', outcome: null }],
    lateAnswer: [
      {
        kind: 'done',
        actionID: expect.any(String),
        value: {
          kind: 'closed',
          state: { kind: 'expired', atMs: 60_001, source: 'policy' },
          result: { kind: 'expired', actionID, source: 'policy' },
        },
        sources: [
          { type: 'kernel.question', id: questionID },
          { type: 'kernel.action', id: actionID },
        ],
      },
    ],
    questions: [{ state: 'expired', expiry_source: 'policy' }],
  });
});

test('it answers still running for a replay while its journalled approval runs, and the settled result after a kill and restart', async () => {
  const ctx = setupTest();
  const journal = { toolUseID: 'use-1', operation: 'kernel.answer', count: 0 };

  const asked = await ctx.runNixie(0, { kind: 'never' }, [
    { kind: 'act', operation: 'post.held', input: { text: 'hang' } },
  ]);

  const questionID = z.object({ questionID: z.string() }).parse(asked.results[0]).questionID;
  const answer = { kind: 'answer', questionID, choice: 'approve', journal } as const;

  const running = await ctx.killNixieAfter(
    1000,
    { kind: 'never' },
    [{ ...answer, background: true }, { kind: 'settle' }, answer],
    { results: 1, requests: 0 },
  );

  const replayed = await ctx.runNixie(2000, { kind: 'never' }, [{ kind: 'settle' }, answer]);

  const actionID = z.string().parse(running.results[0]?.actionID);

  expect({
    running: running.results,
    replayed: replayed.results,
    questions: replayed.rows[0]?.questions.map((question) => question.state),
  }).toStrictEqual({
    running: [
      {
        kind: 'failed',
        actionID,
        reason: 'the call this step made is still running; run the script again once it ends',
      },
    ],
    replayed: [
      {
        kind: 'failed',
        actionID,
        reason:
          'The host stopped before this answer was recorded. The question shows what happened.',
      },
    ],
    questions: ['open'],
  });
});

test('it keeps two calls of different operations under one tool use and count as two actions across a restart', async () => {
  const ctx = setupTest();

  const steps = [
    {
      kind: 'act',
      operation: 'post.write-note',
      input: { text: 'pear' },
      journal: { toolUseID: 'use-1', operation: 'post.write-note', count: 0 },
    },
    {
      kind: 'act',
      operation: 'post.deliver',
      input: { text: 'north' },
      journal: { toolUseID: 'use-1', operation: 'post.deliver', count: 0 },
    },
    { kind: 'settle' },
  ] as const;

  const first = await ctx.runNixie(0, { kind: 'never' }, steps);
  const replayed = await ctx.runNixie(0, { kind: 'never' }, steps);

  expect({
    first: first.results.map((result) => result.kind),
    replayed: replayed.results.map((result) => result.actionID),
    actions: replayed.rows[0]?.actions.map((action) => action.operation).toSorted(),
    requests: ctx.requests.length,
  }).toStrictEqual({
    first: ['done', 'sending'],
    replayed: first.results.map((result) => result.actionID),
    actions: ['post.deliver', 'post.write-note'],
    requests: 1,
  });
});
