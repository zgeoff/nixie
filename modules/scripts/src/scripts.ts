import { defineFeature, done, field } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import type { Answer, Replay } from '@heynixie/replay';
import { messageType, messages, runner } from '@heynixie/threads';
import type { Step, StepTx } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CODE_LIMIT_CHARACTERS, HELP } from './constants.ts';
import { makeAct } from './make-act.ts';
import { readUsedActions } from './read-used-actions.ts';
import { runScript } from './run-script.ts';
import type { Heard, ScriptRan } from './run-script.ts';
import { SCRIPTS_PROJECTION, createScriptsTables } from './scripts-projection.ts';
import type { ScriptWords, ScriptsScope, ScriptsTables } from './types.ts';

export interface ScriptsOptions {
  // null refuses every script.
  readonly replay: Replay | null;
}

const RUN = z.object({
  code: z.string().min(1),

  // The operations whose instructions the model hasn't read. The surface fills it in.
  unread: z.array(z.string()).default([]),
});

const STARTED = z.object({ scriptID: z.string() });

const LINE = z.object({
  operation: z.string(),
  became: z.string(),
  times: z.number(),
  why: field.outsideText().exactOptional(),
});

const OUTCOME = z.object({
  state: z.enum(['returned', 'threw', 'stopped', 'waits', 'running']),

  // JSON of what the script returned. Any of these may hold words from outside nixie.
  result: field.outsideText().exactOptional(),
  why: field.outsideText().exactOptional(),

  // What the script did, however it ended.
  actions: z.array(LINE),

  // It may hold the words of a private result.
  isPrivate: z.boolean(),
});

type Outcome = z.infer<typeof OUTCOME>;

const start = messageType({ value: z.object({ scriptID: z.string() }) });

const news = messageType({
  value: OUTCOME,
  words: (shown) =>
    `${shown.state === 'waits' ? 'The script still waits' : 'The script that waited has ended'}: ${JSON.stringify(shown)}`,
});

// One tool that runs a script against nixie's operations. Each script is a thread of its own, which
// acts through the same path as a tool does, and what it acts as is its starter's.
export function scripts(options: ScriptsOptions) {
  // Who waits in this process for a script to end or to wait, and the scripts that just have.
  const waiters = new Map<string, () => void>();
  const settled = new Set<string>();

  // The surface gives them before any script can run.
  const held: { words: ScriptWords | null } = { words: null };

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
      threads: messages({ start, news }),
      work: runner<ScriptsScope>({ slots: 4, step: (step) => runStep(step) }),
    },
  });

  const runStep = async (step: Step<ScriptsScope>): Promise<void> => {
    const scriptID = step.thread.run?.id;
    const replay = options.replay;
    const words = held.words;

    invariant(scriptID !== undefined, 'a script runs in a run of its own');
    invariant(replay !== null && words !== null, 'a script started with nowhere to run');

    const unread = await step.unread();

    const listings = step.capability.list();
    const offered = [...listings.map((listing) => listing.operation), HELP];

    const kept = await step.commit((tx) => readKept(tx, scriptID, offered, words.zone()));

    const counted = { heard: kept.heard.length };
    const script = kept.script;

    const heardKeys = new Set(kept.heard.map((one) => `${one.operation}#${String(one.count)}`));

    const ran: ScriptRan =
      script === null
        ? {
            end: { kind: 'stopped', reason: 'the script was forgotten' },
            report: [],
            sources: [],
            isPrivate: false,
          }
        : await runScript({
            replay: (history) => replay(script, history),
            heard: kept.heard,
            unread: new Set(kept.unread),
            act: makeAct({
              listings,
              words,
              zone: script.zone,
              act: step.act,
              findAction: step.findAction,
              heard: heardKeys,
            }),
            keepHeard: async (heard) => {
              const after = counted.heard;

              counted.heard += heard.length;

              await step.commit((tx) => writeHeard(tx, scriptID, after, heard));
            },
          });

    await step.commit(async (tx) => {
      await tx.take(unread);

      await writeOutcome(tx, step.thread.id, scriptID, ran);

      tx.afterCommit(() => {
        settle(scriptID);
      });
    });
  };

  const writeOutcome = async (
    tx: StepTx<ScriptsScope>,
    threadID: string,
    scriptID: string,
    ran: ScriptRan,
  ): Promise<void> => {
    const row = await readScript(tx, scriptID);

    const outcome = toOutcome(ran);
    const subject = tx.newSubject('scripts.outcome');

    // The outcome is a subject of its own, so a forget of what the script read takes all of it.
    await tx.append({
      kind: ran.end.kind === 'waits' ? 'scripts.waits' : 'scripts.ended',
      subject,
      references: ran.sources.map((target) => ({ role: 'copies', target })),
      clear: { scriptID },
      payload: outcome,
    });

    const isOver = ran.end.kind !== 'waits';
    const unknown = outcome.actions.filter((line) => line.became === 'unknown');

    // A script that only goes on waiting is no news, until nobody can say whether something was sent.
    if (row.is_told === 1 && (isOver || unknown.length > 0)) {
      await kit.uses.threads.deliver(tx.wired, row.starter_id, 'news', {
        key: isOver ? scriptID : `${scriptID}:unknown:${JSON.stringify(unknown)}`,
        value: outcome.isPrivate
          ? {
              state: outcome.state,
              why: 'What it read is private, so this message leaves the rest out.',
              actions: outcome.actions.map((line) => ({
                operation: line.operation,
                became: line.became,
                times: line.times,
              })),
              isPrivate: true,
            }
          : outcome,
        copies: [subject, ...ran.sources],
        wake: true,
      });
    }

    if (isOver) {
      await kit.uses.work.finish(tx.wired, threadID, { leave: 'ended' });
    }
  };

  const feature = kit.feature({
    operations: {
      'scripts.run': kit.operation({
        description: 'Runs a script against nixie.',
        input: RUN,
        content: ['code'],
        output: STARTED,
        check: (input) => {
          if (options.replay === null) {
            return {
              kind: 'invalid',
              path: ['code'],
              message: 'nixie has nowhere to run a script',
            };
          }

          if (input.code.length > CODE_LIMIT_CHARACTERS) {
            return {
              kind: 'invalid',
              path: ['code'],
              message: `is longer than ${String(CODE_LIMIT_CHARACTERS)} characters, so split it`,
            };
          }

          const used = readUsedActions(input.code);

          return used.kind === 'refused'
            ? { kind: 'invalid', path: ['code'], message: used.message }
            : undefined;
        },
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
            payload: { code: input.code, unread: input.unread },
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
        description: 'Reads what a script returned, what it did, and what it waits for.',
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

          if (row.state !== 'ended') {
            // Its end goes to the thread as a message from now on.
            await tx.append({
              kind: 'scripts.told',
              subject: { type: 'scripts.script', id: input.scriptID },
            });
          }

          if (row.state === 'running' || row.outcome_event_id === null) {
            return done({ state: 'running' as const, actions: [], isPrivate: false });
          }

          const read = await tx.readPayload(row.outcome_event_id);

          const outcome: Outcome =
            read.kind === 'present'
              ? OUTCOME.parse(read.payload)
              : {
                  state: 'stopped',
                  why: 'what it returned was forgotten',
                  actions: [],
                  isPrivate: false,
                };

          return done(outcome);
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
    useWords: (words: ScriptWords): void => {
      held.words = words;
    },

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

const OPERATIONS = z.array(z.string());

// The script with all that it heard, and what it may name, which its first step keeps for good.
async function readKept(
  tx: WriteTx<ScriptsScope>,
  scriptID: string,
  offered: readonly string[],
  zone: string,
) {
  const row = await readScript(tx, scriptID);
  const started = await tx.readPayload(row.event_id);

  if (row.operations === null) {
    await tx.append({
      kind: 'scripts.opened',
      subject: { type: 'scripts.script', id: scriptID },
      clear: { operations: [...offered], zone },
    });
  }

  const rows = await tx.db
    .selectFrom('scripts_heard')
    .selectAll()
    .where('script_id', '=', scriptID)
    .orderBy('position')
    .execute();

  const heard: Heard[] = [];

  for (const one of rows) {
    const key = `${one.operation}#${String(one.count)}`;

    heard.push({
      operation: one.operation,
      count: one.count,
      kind: one.kind,
      answer: one.event_id === null ? null : await readAnswer(tx, one.event_id, key),
    });
  }

  const input = started.kind === 'present' ? RUN.parse(started.payload) : null;

  return {
    heard,
    unread: input?.unread ?? [],
    script:
      input === null
        ? null
        : {
            code: input.code,
            operations:
              row.operations === null ? offered : OPERATIONS.parse(JSON.parse(row.operations)),
            atMs: row.started_at_ms,
            zone: row.zone ?? zone,
          },
  };
}

function readScript(tx: Pick<WriteTx<ScriptsScope>, 'db'>, scriptID: string) {
  return tx.db
    .selectFrom('scripts_scripts')
    .selectAll()
    .where('script_id', '=', scriptID)
    .executeTakeFirstOrThrow();
}

const ANSWER = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), value: z.json() }),
  z.object({ ok: z.literal(false), kind: z.string(), reason: z.string() }),
]);

const HEARD_ANSWERS = z.object({ answers: z.record(z.string(), ANSWER) });

async function readAnswer(
  tx: WriteTx<ScriptsScope>,
  eventID: string,
  key: string,
): Promise<Answer | null> {
  const read = await tx.readPayload(eventID);

  return read.kind === 'present' ? (HEARD_ANSWERS.parse(read.payload).answers[key] ?? null) : null;
}

async function writeHeard(
  tx: WriteTx<ScriptsScope>,
  scriptID: string,
  after: number,
  heard: readonly Heard[],
): Promise<void> {
  const own = heard.flatMap((one) =>
    one.answer === null ? [] : [[`${one.operation}#${String(one.count)}`, one.answer]],
  );

  await tx.append({
    kind: 'scripts.heard',
    subject: { type: 'scripts.script', id: scriptID },
    clear: {
      after,
      heard: heard.map((one) => ({
        operation: one.operation,
        count: one.count,
        kind: one.kind,
        isHere: one.answer !== null,
      })),
    },
    ...(own.length === 0
      ? {}
      : { payload: HEARD_ANSWERS.parse({ answers: Object.fromEntries(own) }) }),
  });
}

function toOutcome(ran: ScriptRan): Outcome {
  const end = ran.end;
  const report = { actions: [...ran.report], isPrivate: ran.isPrivate };

  if (end.kind === 'returned') {
    return { state: 'returned', result: JSON.stringify(end.value), ...report };
  }

  if (end.kind === 'waits') {
    return { state: 'waits', ...report };
  }

  return end.kind === 'threw'
    ? { state: 'threw', why: end.message, ...report }
    : { state: 'stopped', why: end.reason, ...report };
}
