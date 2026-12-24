import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ignoreRejection } from '@zgeoff/std';
import { createAppClient } from './app-client.ts';
import { buildScriptedReplies } from './build-scripted-replies.ts';
import { collectListedTasks } from './collect-listed-tasks.ts';
import { hasText } from './has-text.ts';
import { pickTaskMove } from './pick-task-move.ts';
import { readLastModelInput, readLastSystemPrompt } from './read-last-model-input.ts';
import { serveControl } from './serve-control.ts';
import { spawnNixie } from './spawn-nixie.ts';
import { startContainerRemoval } from './start-container-removal.ts';
import { startScriptedModel } from './start-scripted-model.ts';
import type { ScriptedModel } from './start-scripted-model.ts';
import { superviseNixie } from './supervise-nixie.ts';
import { writeRecordLines } from './write-record-lines.ts';
import type { SeenRecords } from './write-record-lines.ts';

// The app of the verify CLI's `local` target. It prints one ready line with its endpoints, then a
// line per conversation record for the stream driver, and stops everything on SIGTERM.
export async function runVerifyHarness(): Promise<void> {
  // The stack stops everything and removes the harness's folder when this function ends: after a
  // stop, which ends the record stream, and after a failed start alike.
  await using stack = new AsyncDisposableStack();

  const stopped = new AbortController();

  process.once('SIGTERM', () => {
    stopped.abort();
  });

  const folder = await mkdtemp(join(tmpdir(), 'nixie-verify-'));

  // It comes last, so a slow Docker holds up nothing else that the stop does.
  const cleanup = { run: () => rm(folder, { recursive: true, force: true }) };

  stack.defer(() => cleanup.run());

  const seen: SeenRecords = { sequence: 0, events: [] };

  // The page says only that the provider refused a request, so the reason goes in with the records.
  const model = startScriptedModel((reason) => {
    writeLine({
      event: 'record',
      sequence: seen.sequence,
      kind: 'scripted-model.refused',
      text: reason,
    });
  });

  stack.defer(model.stop);

  // A start with NIXIE_VERIFY_CODE=1 runs the model's code in Docker containers.
  const hasCode = process.env['NIXIE_VERIFY_CODE'] === '1';

  const nixie = await spawnNixie({ folder, modelURL: model.url, hasCode });

  // A stop in the middle of a code run can end nixie, and this harness, before the container goes.
  if (hasCode) {
    cleanup.run = startContainerRemoval({ folder, dataPath: nixie.dataPath, env: nixie.env });
  }

  stack.defer(nixie.stop);

  const url = await nixie.start();

  const running = { isRunning: true };
  const restart: { failure: Error | null } = { failure: null };

  ignoreRejection(
    superviseNixie({
      stopped: stopped.signal,
      waitForExit: nixie.waitForExit,
      restart: async () => {
        await nixie.start();
      },
      onRunningChange: (isRunning) => {
        running.isRunning = isRunning;
      },
      onRestartFailed: (error) => {
        restart.failure = error;

        stopped.abort();
      },
    }),
    'onRestartFailed ends the harness with the error',
  );

  const code = await nixie.issueCode();
  const app = await createAppClient(url, code);

  const control = serveControl({
    isNixieRunning: () => running.isRunning,
    addReply: (reply) => {
      const replies = buildScriptedReplies(reply, {
        nowMs: () => Date.now() + nixie.readSkippedMs(),
      });

      model.addReplies(...replies);

      return replies.length;
    },
    advanceClock: (minutes) => {
      nixie.advanceClock(minutes * 60_000);

      return minutes;
    },
    advanceToTask: async (name) => {
      const tasks = await app.readTasks();

      const move = pickTaskMove(tasks, name, Date.now() + nixie.readSkippedMs());

      if (move === null) {
        return null;
      }

      nixie.advanceClock(move.skipMs);

      return new Date(move.dueAtMs).toISOString();
    },
    updateSandboxHost: async (state) => {
      await nixie.updateSandboxHost(state);

      // nixie asks the host about once a minute, so this makes it ask now
      nixie.advanceClock(60_000);
    },
    countModelRequests: (text) => countModelRequests(model, text),
    readTasks: async () => {
      const tasks = await app.readTasks();

      return { tasks: collectListedTasks(tasks, seen.events) };
    },
    readActionProposals: async () => {
      const held = await app.readHeldActions();

      return {
        proposals: held.map((action) => ({ proposalID: action.shortID, tool: action.operation })),
      };
    },
    readModelInput: () => ({
      text: readLastModelInput(model.requests),
      system: readLastSystemPrompt(model.requests),
    }),
    readDevices: async () => {
      const names = await app.readDeviceNames();

      return { devices: names.map((name) => ({ name })) };
    },
  });

  stack.defer(() => control.stop(true));

  writeLine({
    event: 'ready',

    // the session cookie is Secure, which Chrome keeps on plain HTTP only for localhost
    web: url,
    control: control.url.href,
    cli: nixie.cliPath,
    db: nixie.dataPath,
  });

  while (!stopped.signal.aborted) {
    try {
      await writeRecordLines(app, stopped.signal, seen);
    } catch {
      // the stop signals the whole process group, so nixie stops and the stream fails; a kill stops
      // nixie too, and the supervisor starts it again
      await Bun.sleep(250);
    }
  }

  if (restart.failure !== null) {
    throw restart.failure;
  }
}

function writeLine(line: Readonly<Record<string, unknown>>): void {
  process.stdout.write(`${JSON.stringify(line)}\n`);
}

// how long a check waits for the model to receive text
const modelWaitMs = 10_000;

// A request that the model has not received yet counts too once it arrives, so the wait is for the
// turn that a record wakes.
async function countModelRequests(model: ScriptedModel, text: string): Promise<number> {
  const deadlineMs = Date.now() + modelWaitMs;

  for (;;) {
    const count = model.requests.filter((body) => hasText(body, text)).length;

    if (count > 0 || Date.now() >= deadlineMs) {
      return count;
    }

    await Bun.sleep(100);
  }
}

if (import.meta.main) {
  await runVerifyHarness();

  process.exit(0);
}
