import { defineFeature, done } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { messageType, messages, runner } from '@heynixie/threads';
import type { Step } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { runScript } from './run-script.ts';
import type { ScriptRan } from './run-script.ts';
import { SCRIPTS_PROJECTION, createScriptsTables } from './scripts-projection.ts';
import type { ScriptRuntime, ScriptsScope, ScriptsTables } from './types.ts';

export interface ScriptsOptions {
  // null refuses every script.
  readonly runtime: ScriptRuntime | null;
}

const CODE = z.object({ code: z.string().min(1) });
const STARTED = z.object({ scriptID: z.string() });

const OUTCOME = z.object({
  state: z.enum(['returned', 'threw', 'stopped', 'waits', 'running']),
  detail: z.json(),

  // It may hold the words of a private result.
  isPrivate: z.boolean(),
});

const start = messageType({ value: z.object({ scriptID: z.string() }) });

const ended = messageType({
  value: OUTCOME,
  words: (shown) => `The script that waited has ${shown.state}: ${JSON.stringify(shown.detail)}`,
});

type Outcome = z.infer<typeof OUTCOME>;

// One tool that runs a script against nixie's operations. Each script is a thread of its own, which
// acts through the same path as a tool does, and what it acts as is its starter's.
export function scripts(options: ScriptsOptions) {
  // Who waits in this process for a script to end or to wait, and the scripts that just have.
  const waiters = new Map<string, () => void>();
  const settled = new Set<string>();

  const settle = (scriptID: string): void => {
    const waiter = waiters.get(scriptID);

    if (waiter === undefined) {
      settled.add(scriptID);
    } else {
      waiters.delete(scriptID);

      waiter();
    }
  };

  const kit = defineFeature<ScriptsTables>()({
    name: 'scripts',
    subjects: { script: {}, outcome: {} },
    migrations: [{ name: 'create-scripts', up: createScriptsTables }],
    uses: {
      threads: messages({ start, ended }),
      work: runner<ScriptsScope>({ slots: 4, step: (step) => runStep(step) }),
    },
  });

  const runStep = async (step: Step<ScriptsScope>): Promise<void> => {
    const scriptID = step.thread.run?.id;

    invariant(scriptID !== undefined, 'a script runs in a run of its own');
    invariant(options.runtime !== null, 'a script started with nowhere to run');

    const unread = await step.unread();

    // Taken first, which marks the thread as in a step. A replayed action drops the late message that
    // woke this one, and then only that mark brings a step back after a crash.
    const kept = await step.commit(async (tx) => {
      await tx.take(unread);

      const row = await readScript(tx, scriptID);
      const started = await tx.readPayload(row.event_id);

      const heard = await tx.db
        .selectFrom('scripts_heard')
        .selectAll()
        .where('script_id', '=', scriptID)
        .execute();

      return {
        row,
        code: started.kind === 'present' ? CODE.parse(started.payload).code : null,
        heard: new Map(heard.map((one) => [one.count, one])),
      };
    });

    const listings = step.capability.list();

    const ran: ScriptRan =
      kept.code === null
        ? {
            end: { kind: 'stopped', reason: 'the script was forgotten' },
            sources: [],
            isPrivate: false,
          }
        : await runScript({
            runtime: options.runtime,
            code: kept.code,
            operations: listings.map((listing) => listing.operation),
            unkept: new Set(
              listings
                .filter((listing) => !listing.keepsResult)
                .map((listing) => listing.operation),
            ),
            atMs: kept.row.started_at_ms,
            seed: scriptID,
            heard: kept.heard,
            act: step.act,
            keepHeard: async (count, heard) => {
              await step.commit((tx) =>
                tx.append({
                  kind: 'scripts.heard',
                  subject: { type: 'scripts.script', id: scriptID },
                  clear: { count, operation: heard.operation, kind: heard.kind },
                }),
              );
            },
            signal: step.stopped,
          });

    await step.commit(async (tx) => {
      const end = ran.end;

      if (end.kind === 'waits') {
        await tx.append({
          kind: 'scripts.waits',
          subject: { type: 'scripts.script', id: scriptID },
          clear: { operation: end.operation },
        });
      } else {
        await writeEnded(tx, step.thread.id, scriptID, ran);
      }

      tx.afterCommit(() => {
        settle(scriptID);
      });
    });
  };

  const writeEnded = async (
    tx: WriteTx<ScriptsScope>,
    threadID: string,
    scriptID: string,
    ran: ScriptRan,
  ): Promise<void> => {
    const row = await readScript(tx, scriptID);

    const outcome = toOutcome(ran);
    const subject = tx.newSubject('scripts.outcome');

    // The outcome is a subject of its own, so a forget of what the script read takes all of it.
    await tx.append({
      kind: 'scripts.ended',
      subject,
      references: ran.sources.map((target) => ({ role: 'copies', target })),
      clear: { scriptID },
      payload: outcome,
    });

    if (row.is_told === 1) {
      await kit.uses.threads.deliver(tx.wired, row.starter_id, 'ended', {
        key: scriptID,
        value: outcome.isPrivate
          ? { ...outcome, detail: 'It is private, so this message leaves it out.' }
          : outcome,
        copies: [subject, ...ran.sources],
        wake: true,
      });
    }

    await kit.uses.work.finish(tx.wired, threadID, { leave: 'ended' });
  };

  const feature = kit.feature({
    operations: {
      'scripts.run': kit.operation({
        description:
          'Runs a script against nixie. Write the body of an async function in TypeScript: await nixie.<area>.<action>(input), then return what you want to see.',
        input: CODE,
        content: ['code'],
        output: STARTED,
        check: () =>
          options.runtime === null
            ? { kind: 'invalid', path: ['code'], message: 'nixie has nowhere to run a script' }
            : undefined,
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: (input) => ({
          sentence: 'Run a script',
          fields: [{ label: 'Script', value: input.code }],
        }),
        apply: async (tx, input) => {
          const cause = tx.action.cause;
          const starterID = cause.find((subject) => subject.type === 'threads.thread')?.id;

          invariant(starterID !== undefined, 'only a thread starts a script');

          const script = tx.newSubject('scripts.script');
          const threadID = `scripts/${script.id}`;

          await tx.append({
            kind: 'scripts.started',
            subject: script,
            clear: { starterID, atMs: tx.nowMs },
            payload: { code: input.code },
          });

          await kit.uses.work.open(tx.wired, {
            id: threadID,
            name: 'A script',
            cause,
            startedBy: starterID,
          });

          // What its starter may do now, less what no script may.
          const own = await kit.uses.work.readReach(tx.wired, threadID);
          const starter = await kit.uses.work.readReach(tx.wired, starterID);

          await kit.uses.work.begin(tx.wired, threadID, {
            run: script,
            operations: (own?.operations ?? []).filter((name) =>
              starter?.operations.includes(name),
            ),
          });

          await kit.uses.threads.deliver(tx.wired, threadID, 'start', {
            key: script.id,
            value: { scriptID: script.id },
            copies: [],
            wake: true,
          });

          return done({ scriptID: script.id });
        },
      }),

      // The surface asks for it once the script has ended or waits. No model sees it as a tool.
      'scripts.result': kit.operation({
        description: 'Reads what a script returned, or what it waits for.',
        input: STARTED,
        output: OUTCOME,
        isPrivate: (_input, output) => output.isPrivate,
        impact: () => ({
          changesData: true,
          undoable: true,
          destinations: [],
          widensAccess: false,
        }),
        describe: () => ({ sentence: 'Read the result of a script', fields: [] }),
        apply: async (tx, input) => {
          const row = await readScript(tx, input.scriptID);

          if (row.ended_event_id !== null) {
            const read = await tx.readPayload(row.ended_event_id);

            const outcome: Outcome =
              read.kind === 'present'
                ? OUTCOME.parse(read.payload)
                : { state: 'stopped', detail: 'what it returned was forgotten', isPrivate: false };

            return done(outcome);
          }

          // Its end goes to the thread as a message from now on.
          await tx.append({
            kind: 'scripts.told',
            subject: { type: 'scripts.script', id: input.scriptID },
          });

          return done({
            state: row.state === 'waiting' ? ('waits' as const) : ('running' as const),
            detail: row.waits_for,
            isPrivate: false,
          });
        },
      }),
    },
    projections: [kit.projection(SCRIPTS_PROJECTION)],

    // Answers whoever asks after a restart about a script that had settled before it.
    workers: [
      kit.worker({
        name: 'settled',
        everyMs: 500,
        work: async (context) => {
          for (const scriptID of waiters.keys()) {
            const row = await context.read((tx) => readScript(tx, scriptID));

            if (row.state !== 'running') {
              settle(scriptID);
            }
          }
        },
      }),
    ],
  });

  return {
    feature,

    // Settles once the script has ended or waits for an answer.
    whenSettled: (scriptID: string): Promise<void> => {
      if (settled.delete(scriptID)) {
        return Promise.resolve();
      }

      const waiting = Promise.withResolvers<void>();

      waiters.set(scriptID, waiting.resolve);

      return waiting.promise;
    },
  };
}

export type Scripts = ReturnType<typeof scripts>;

function readScript(tx: Pick<WriteTx<ScriptsScope>, 'db'>, scriptID: string) {
  return tx.db
    .selectFrom('scripts_scripts')
    .selectAll()
    .where('script_id', '=', scriptID)
    .executeTakeFirstOrThrow();
}

function toOutcome(ran: ScriptRan): Outcome {
  const end = ran.end;

  const detail = match(end)
    .returnType<unknown>()
    .with({ kind: 'returned' }, (returned) => returned.value)
    .with({ kind: 'threw' }, (threw) => threw.message)
    .with({ kind: 'stopped' }, (stopped) => stopped.reason)
    .with({ kind: 'waits' }, (waits) => waits.operation)
    .exhaustive();

  return { state: end.kind, detail: z.json().parse(detail), isPrivate: ran.isPrivate };
}
