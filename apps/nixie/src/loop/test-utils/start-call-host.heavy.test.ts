import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { z } from 'zod';

function setupTest() {
  // What the resume child prints: the loop's record of the turn, the conversation, and each request
  // the model got after the restart.
  const entrySchema = z.object({
    kind: z.string(),
    detail: z.object({ outcome: z.string().optional() }),
  });

  const messageSchema = z.looseObject({ role: z.string() });
  const requestSchema = z.object({ messages: z.array(messageSchema) });

  const printedSchema = z.object({
    texts: z.array(z.string().nullable()),
    entries: z.array(entrySchema),
    requests: z.array(requestSchema),
  });

  // What the task-resume child prints: the task's and the conversation's transcripts, each task's
  // state, and who sent each request the model got after the restart.
  const taskEntrySchema = z.object({
    kind: z.string(),
    detail: z.looseObject({}),
    text: z.string().nullable(),
  });

  const taskViewSchema = z.object({ state: z.string(), report: z.string().nullable() });

  const taskPrintedSchema = z.object({
    task: z.array(taskEntrySchema),
    conversation: z.array(taskEntrySchema),
    tasks: z.array(taskViewSchema),
    requests: z.array(z.string()),
  });

  const folder = mkdtempSync(join(tmpdir(), 'nixie-call-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-call-child.ts');
  const requests: string[] = [];
  const arrived = Promise.withResolvers<undefined>();
  const service = { isHeld: true };

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  // The first request is held open, as a service that never answers before nixie dies; any later
  // one is answered, so a tool use the restart ran again would end and show here.
  const answerRequest = async (request: Request): Promise<Response> => {
    requests.push(new URL(request.url).pathname);
    arrived.resolve(undefined);

    if (service.isHeld && requests.length === 1) {
      await new Promise<never>(() => {});
    }

    return new Response('north is cold');
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(async () => {
    await server.stop(true);
  });

  const markPath = join(folder, 'killed-commit.json');
  const preloadPath = join(import.meta.dir, 'kill-before-commit-preload.ts');

  // With a kind, the child dies inside the commit that keeps the first event of that kind.
  const spawnChild = (mode: string, killedKind: string | null = null) => {
    const preload = killedKind === null ? [] : ['--preload', preloadPath];

    const child = Bun.spawn(['bun', ...preload, childPath, mode, dataPath, server.url.href], {
      stdout: 'pipe',
      stderr: 'inherit',
      env: { ...Bun.env, NIXIE_KILL_MARK: markPath, NIXIE_KILL_KIND: killedKind ?? '' },
    });

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    return child;
  };

  return {
    requests,

    // Starts nixie, posts a message whose turn calls the probe, and kills the process once the
    // probe's request reaches the service, before any answer.
    postThenKill: async () => {
      const child = spawnChild('act');

      await arrived.promise;

      child.kill('SIGKILL');

      return child.exited;
    },

    // Starts nixie and posts a message whose turn calls the probe, which answers. The process dies
    // after the action finished, inside the commit that would give the loop its result.
    postThenKillBeforeResult: async () => {
      service.isHeld = false;

      const child = spawnChild('act', 'agent.call-ended');

      await child.exited;

      return child.signalCode;
    },

    // Starts nixie, starts a task, and kills the process once the task's final request reaches the
    // model, before its answer commits.
    startTaskThenKill: async () => {
      const child = spawnChild('task-act');
      const reader = child.stdout.getReader();

      const decoder = new TextDecoder();

      let printed = '';

      while (!printed.includes('held')) {
        const chunk = await reader.read();

        invariant(!chunk.done, `the child ended before the task's request: ${printed}`);

        printed += decoder.decode(chunk.value);
      }

      child.kill('SIGKILL');

      return child.exited;
    },

    // Starts nixie with the kill preload and a task whose final request answers at once, so the
    // process dies inside the commit of the task's final reply and turn end. Returns the event kinds
    // that commit held, as the preload wrote them.
    startTaskThenKillInCommit: async () => {
      const child = spawnChild('task-commit-act', 'agent.turn-ended');

      await child.exited;

      const mark = await Bun.file(markPath).text();

      const held: unknown = JSON.parse(mark);
      const signal = child.signalCode;

      return { signal, held: z.array(z.string()).parse(held) };
    },

    // Starts nixie again on the same file, and reads the task once its report's turn ends.
    restartTask: async () => {
      const child = spawnChild('task-resume');

      const output = await new Response(child.stdout).text();

      // The child prints its read on its last line; a library may warn on stdout before it.
      const parsed: unknown = JSON.parse(output.trim().split('\n').at(-1) ?? '');

      return { exitCode: await child.exited, state: taskPrintedSchema.parse(parsed) };
    },

    // Starts nixie again on the same file, and reads the turn once it ends.
    restart: async () => {
      const child = spawnChild('resume');

      const output = await new Response(child.stdout).text();

      // The child prints its read on its last line; a library may warn on stdout before it.
      const parsed: unknown = JSON.parse(output.trim().split('\n').at(-1) ?? '');

      return { exitCode: await child.exited, state: printedSchema.parse(parsed) };
    },
  };
}

test('it ends a tool use a kill cut off as unknown, runs it no more, and answers once after the restart', async () => {
  const ctx = setupTest();

  await ctx.postThenKill();

  const restarted = await ctx.restart();

  expect({
    exitCode: restarted.exitCode,
    requests: ctx.requests,
    texts: restarted.state.texts,
    calls: restarted.state.entries.flatMap((entry) =>
      entry.kind === 'call-ended' ? [entry.detail.outcome] : [],
    ),
    results: restarted.state.requests.flatMap((request) =>
      request.messages.filter((message) => message.role === 'result'),
    ),
  }).toStrictEqual({
    exitCode: 0,
    requests: ['/words/north'],
    texts: ['Probe north for me.', 'I could not tell whether the probe ran.'],
    calls: ['unknown'],
    results: [
      {
        role: 'result',
        callID: 'call-1',
        name: 'probe_wait',
        isError: true,
        text: 'This call was cut off before its result was recorded, so it may or may not have run. Check before you call it again.',
      },
    ],
  });
});

test('it gives the model the real result of an action that finished just before a kill, and runs it no more', async () => {
  const ctx = setupTest();

  const signal = await ctx.postThenKillBeforeResult();
  const restarted = await ctx.restart();

  expect({
    signal,
    exitCode: restarted.exitCode,
    requests: ctx.requests,
    calls: restarted.state.entries.flatMap((entry) =>
      entry.kind === 'call-ended' ? [entry.detail.outcome] : [],
    ),
    results: restarted.state.requests.flatMap((request) =>
      request.messages.filter((message) => message.role === 'result'),
    ),
  }).toStrictEqual({
    signal: 'SIGKILL',
    exitCode: 0,
    requests: ['/words/north'],
    calls: ['done'],
    results: [
      {
        role: 'result',
        callID: 'call-1',
        name: 'probe_wait',
        isError: false,
        text: '{"answer":"north is cold"}',
      },
    ],
  });
});

test("it answers a task's final request that a kill cut before it committed once after the restart, and reports once", async () => {
  const ctx = setupTest();

  await ctx.startTaskThenKill();

  const restarted = await ctx.restartTask();

  const inputTexts = (entries: typeof restarted.state.task) =>
    entries.flatMap((entry): unknown[] =>
      entry.kind === 'input' ? [JSON.parse(entry.text ?? '')] : [],
    );

  expect({
    exitCode: restarted.exitCode,
    tasks: restarted.state.tasks,
    requests: restarted.state.requests,
    taskRequestEnds: restarted.state.task.flatMap((entry) =>
      entry.kind === 'request-ended' ? [[entry.detail['outcome'], entry.detail['error']]] : [],
    ),
    taskTurnEnds: restarted.state.task.flatMap((entry) =>
      entry.kind === 'turn-ended' ? [entry.detail['outcome']] : [],
    ),
    conversationInputs: inputTexts(restarted.state.conversation),
  }).toStrictEqual({
    exitCode: 0,
    tasks: [{ state: 'done', report: 'The Wren kettle is the quietest.' }],
    requests: ['task', 'conversation'],
    taskRequestEnds: [['interrupted', null]],
    taskTurnEnds: ['finished'],
    conversationInputs: [
      {
        text: 'Report from the task "Compare kettles":\n\nThe Wren kettle is the quietest.',
        from: 'sender',
        sender: 'conversation.received',
      },
    ],
  });
});

test("it rolls back a task's final reply, its turn end and its report together when a kill lands inside their commit, and reports once after the restart", async () => {
  const ctx = setupTest();

  const killed = await ctx.startTaskThenKillInCommit();
  const restarted = await ctx.restartTask();

  const inputTexts = (entries: typeof restarted.state.task) =>
    entries.flatMap((entry): unknown[] =>
      entry.kind === 'input' ? [JSON.parse(entry.text ?? '')] : [],
    );

  expect({
    killed,
    exitCode: restarted.exitCode,
    tasks: restarted.state.tasks,
    requests: restarted.state.requests,
    taskRequestEnds: restarted.state.task.flatMap((entry) =>
      entry.kind === 'request-ended' ? [[entry.detail['outcome'], entry.detail['error']]] : [],
    ),
    taskTurnEnds: restarted.state.task.flatMap((entry) =>
      entry.kind === 'turn-ended' ? [entry.detail['outcome']] : [],
    ),
    conversationInputs: inputTexts(restarted.state.conversation),
  }).toStrictEqual({
    killed: {
      signal: 'SIGKILL',
      held: [
        'tasks.replied',
        'tasks.task',
        'threads.said',
        'threads.message',
        'agent.message',
        'agent.thread',
        'tasks.metered',
        'tasks.run',
        'agent.turn-ended',
        'agent.thread',
        'conversation.received',
        'conversation.message',
        'threads.delivered',
        'threads.message',
        'threads.run-ended',
        'threads.thread',
        'tasks.ended',
        'tasks.task',
      ],
    },
    exitCode: 0,
    tasks: [{ state: 'done', report: 'The Wren kettle is the quietest.' }],
    requests: ['task', 'conversation'],
    taskRequestEnds: [['interrupted', null]],
    taskTurnEnds: ['finished'],
    conversationInputs: [
      {
        text: 'Report from the task "Compare kettles":\n\nThe Wren kettle is the quietest.',
        from: 'sender',
        sender: 'conversation.received',
      },
    ],
  });
});
