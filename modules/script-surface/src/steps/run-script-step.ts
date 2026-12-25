import type { ModelWords, ReadTriggers } from '@heynixie/agent';
import type { ActionResult, Clock, Log } from '@heynixie/kernel';
import { toFunctionPath } from '@heynixie/script-replay';
import type { End, FunctionPath, Script, UsedFunctions } from '@heynixie/script-replay';
import { lateResult } from '@heynixie/threads';
import type { Message, Step, StepEnd, StepTx, TriggerListing } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { createScriptCalls } from '../calls/create-script-calls.ts';
import { toAnswer } from '../calls/to-answer.ts';
import {
  CALLS_LIMIT,
  HELP_FUNCTION,
  SCRIPT_KINDS,
  SCRIPT_SUBJECT_TYPE,
  SHOW_FUNCTION,
} from '../constants.ts';
import type { FunctionPicker } from '../functions/make-function-picker.ts';
import type { PickedFunctions } from '../functions/pick-functions.ts';
import { writeScriptEnd } from '../outcome/write-script-end.ts';
import type { EndParts } from '../outcome/write-script-end.ts';
import { writeTold } from '../outcome/write-told.ts';
import { parseFunctions } from '../state/parse-functions.ts';
import { readScript } from '../state/read-script.ts';
import type { StoredScript } from '../state/read-script.ts';
import type { CreateExecuteSurfaceOptions, ScriptEnd, ScriptsScope } from '../types.ts';
import { buildInterrupted } from './build-interrupted.ts';
import { createStepEngine } from './create-step-engine.ts';
import type { EngineParts, StepEngine } from './create-step-engine.ts';
import { hasForgedCall } from './has-forged-call.ts';
import { pickGone } from './pick-gone.ts';
import { pickStopReason } from './pick-stop-reason.ts';
import { readRestoredEnd } from './read-restored-end.ts';

export interface StepParts extends EndParts {
  // Null where nixie runs no script, so a stored one ends.
  readonly engine: EngineParts | null;
  readonly words: ModelWords;
  readonly ownerName: string;
  readonly readZone: CreateExecuteSurfaceOptions['readZone'];
  readonly clock: Pick<Clock, 'now' | 'sleep'>;
  readonly pickOffered: FunctionPicker;
  readonly triggers: ReadTriggers | null;
  readonly log: Log;

  // How often in a row the sandbox did not open, by script.
  readonly retries: Map<string, number>;

  // How many steps in a row met only silent sandboxes, by script.
  readonly silences: Map<string, number>;
}

// Goes on with a script: replays it with all that it heard, makes the calls it wants, keeps what they
// became, and replays again, until it ends or everything it waits for is outside.
export async function runScriptStep(
  parts: StepParts,
  step: Step<ScriptsScope>,
): Promise<StepEnd | void> {
  const scriptID = step.thread.id;

  if (parts.engine === null) {
    await runEnd(parts, step, { state: 'stopped', why: 'nixie runs no scripts any more' });

    return;
  }

  parts.watch.setPhase(scriptID, { kind: 'steps' });

  const engine = createStepEngine(parts.engine, step);
  const stopping = parts.watch.openStopping(scriptID);

  try {
    return await goOn(parts, step, {
      engine,
      stopping: stopping.signal,
      readFunctions: parts.engine.process.readFunctions,
    });
  } catch (error) {
    parts.watch.setPhase(scriptID, null);
    throw error;
  } finally {
    stopping.close();

    await engine.close();
  }
}

async function runEnd(
  parts: StepParts,
  step: Step<ScriptsScope>,
  end: ScriptEnd,
  knows: 'starter' | 'nobody' = 'nobody',
): Promise<void> {
  const messages = await step.unread();

  await step.commit(async (tx) => {
    await writeTaken(tx, parts, messages);

    const stored = await readOwnScript(tx, step.thread.id);

    await writeScriptEnd(tx, parts, {
      script: stored,
      end,
      ...(knows === 'starter' ? { heardBy: stored.row.starter_id } : {}),
    });
  });
}

// Marks what woke the script as read. A late answer to a call that the script heard of as unknown goes
// to its caller, since the script went on without it.
async function writeTaken(
  tx: StepTx<ScriptsScope>,
  parts: StepParts,
  messages: readonly Message[],
): Promise<void> {
  await tx.take(messages);

  for (const message of messages) {
    if (lateResult.is(message) && message.value !== null) {
      await writeSettledTold(tx, parts, message.value);
    }
  }
}

interface LateAnswer {
  readonly operation: string;
  readonly result: ActionResult;
}

async function writeSettledTold(
  tx: StepTx<ScriptsScope>,
  parts: StepParts,
  late: LateAnswer,
): Promise<void> {
  const settled = toAnswer(late.result, null, parts.ownerName);
  const actionID = 'actionID' in late.result ? late.result.actionID : null;

  if (settled === null || settled.kind === 'unknown' || actionID === null) {
    return;
  }

  const heard = await tx.db
    .selectFrom('scripts_heard')
    .innerJoin('scripts_scripts', 'scripts_scripts.script_id', 'scripts_heard.script_id')
    .select('scripts_scripts.starter_id')
    .where('scripts_heard.action_id', '=', actionID)
    .where('scripts_heard.kind', '=', 'unknown')
    .executeTakeFirst();

  if (heard === undefined) {
    return;
  }

  await writeTold(
    tx.wired,
    {
      deliver: (wired, threadID) =>
        parts.messages.deliver(wired, threadID, 'settled', {
          key: actionID,
          value: {
            operation: late.operation,
            became: settled.kind,
            ...(settled.answer.ok ? {} : { why: settled.answer.reason }),
          },
          copies: [{ type: 'kernel.action', id: actionID }],
          wake: true,
        }),
      readThread: (wired, threadID) => parts.messages.readThread(wired, threadID),
    },
    heard.starter_id,
  );
}

async function readOwnScript(tx: StepTx<ScriptsScope>, scriptID: string): Promise<StoredScript> {
  const stored = await readScript(tx, scriptID);

  invariant(stored !== null, 'a thread of the scripts feature is a script');

  return stored;
}

interface HeldStep {
  readonly engine: StepEngine;
  readonly stopping: AbortSignal;
  readonly readFunctions: EngineParts['process']['readFunctions'];
}

// A script can break its own sandbox each time, so the tries end, after about 2 hours of waits.
const SILENT_STEPS_LIMIT = 30;

async function goOn(
  parts: StepParts,
  step: Step<ScriptsScope>,
  held: HeldStep,
): Promise<StepEnd | void> {
  const messages = await step.unread();
  const used = await readUsed(held.readFunctions, step);

  if (used.kind === 'refused') {
    return runEnd(parts, step, { state: 'stopped', why: `it ${used.message}` });
  }

  const opened = await step.commit((tx) => writeOpened(tx, parts, step, used.functions));

  const calls = createScriptCalls({
    step,
    words: parts.words,
    ownerName: parts.ownerName,
    functions: opened.functions,
    triggers: opened.triggers,
    zone: opened.script.zone,
    starterID: opened.stored.row.starter_id,
    clock: parts.clock,
    stopping: held.stopping,
  });

  let heard = opened.stored.heard;
  let forgotten = step.forgotten(opened.forgetSeq);
  let gone = pickGone(opened.stored) ?? opened.restoredEnd;

  while (true) {
    if (forgotten.aborted) {
      const again = await step.commit(async (tx) => ({
        stored: await readOwnScript(tx, step.thread.id),
        forgetSeq: await tx.readLastForgetSeq(),
      }));

      heard = again.stored.heard;
      gone = pickGone(again.stored) ?? opened.restoredEnd;
      forgotten = step.forgotten(again.forgetSeq);
    }

    if (gone !== null) {
      return runEnd(parts, step, gone);
    }

    const next = await held.engine.replay(opened.script, heard);

    if (next.kind === 'unopened') {
      return runRetry(parts, step, messages, next.why);
    }

    if (next.kind === 'silent') {
      const silences = (parts.silences.get(step.thread.id) ?? 0) + 1;

      if (silences < SILENT_STEPS_LIMIT) {
        parts.silences.set(step.thread.id, silences);

        return runRetry(parts, step, messages, next.why);
      }
    }

    parts.retries.delete(step.thread.id);
    parts.silences.delete(step.thread.id);

    if (next.kind === 'silent') {
      const hasActed = await step.commit((tx) => readHasActed(tx, step.thread.id));

      return runEnd(parts, step, {
        state: 'stopped',
        why: `the place where scripts run never answered, however often nixie tried${hasActed ? '. Part of this may have happened. Check before you do it again' : ''}`,
      });
    }

    if (next.kind === 'ended') {
      return runEnd(parts, step, toScriptEnd(next.end));
    }

    if (next.kind !== 'wants') {
      return runEnd(parts, step, { state: 'stopped', why: pickStopReason(next) });
    }

    if (heard.length + next.calls.length > CALLS_LIMIT) {
      return runEnd(parts, step, {
        state: 'stopped',
        why: `it made more than ${CALLS_LIMIT.toLocaleString('en')} calls`,
      });
    }

    const named = opened.script.functions.map((one) => one.operation);

    if (hasForgedCall(next.calls, heard, named)) {
      return runEnd(parts, step, {
        state: 'stopped',
        why: 'it asked for a call that its code does not make',
      });
    }

    const round = await calls.run(next.calls, heard);

    if (round.kind === 'stopping') {
      return runEnd(parts, step, buildInterrupted(parts.ownerName), 'starter');
    }

    if (round.kind === 'waits') {
      await step.commit((tx) => writeTaken(tx, parts, round.messages));

      parts.watch.setPhase(step.thread.id, {
        kind: 'waits',
        why: null,
        isForUser: round.isForUser,
      });

      if (round.isForUser) {
        parts.watch.settle(step.thread.id);
      }

      return;
    }

    heard = [...heard, ...round.heard];
  }
}

// What the code names, which the first step fixes. A later step reads the code no more.
async function readUsed(
  readFunctions: EngineParts['process']['readFunctions'],
  step: Step<ScriptsScope>,
): Promise<UsedFunctions> {
  const stored = await step.commit((tx) => readOwnScript(tx, step.thread.id));

  return stored.code === null || stored.row.functions !== null
    ? { kind: 'found', functions: [] }
    : readFunctions(stored.code);
}

interface OpenedScript {
  readonly stored: StoredScript;
  readonly script: Script & { readonly zone: string };
  readonly functions: PickedFunctions;
  readonly triggers: readonly TriggerListing[];
  readonly forgetSeq: number;

  // Set when a restore cut the script, which the user may have resumed since.
  readonly restoredEnd: ScriptEnd | null;
}

// The script as this step finds it. Its first step fixes what a later one must not change.
async function writeOpened(
  tx: StepTx<ScriptsScope>,
  parts: StepParts,
  step: Step<ScriptsScope>,
  used: readonly FunctionPath[],
): Promise<OpenedScript> {
  const scriptID = step.thread.id;

  const listings = await step.capability.listOffered(tx.wired);

  const functions = parts.pickOffered(listings);

  const triggers = await (parts.triggers?.(tx.wired, scriptID) ?? Promise.resolve([]));
  const stored = await readOwnScript(tx, scriptID);
  const forgetSeq = await tx.readLastForgetSeq();

  const row = stored.row;

  const fixed =
    row.zone === null || row.functions === null || row.seed === null
      ? await writeFixed(tx, parts, scriptID, { picked: functions, used })
      : {
          zone: row.zone,
          functions: parseFunctions(row.functions),
          seed: row.seed,
        };

  return {
    stored,
    functions,
    triggers,
    forgetSeq,
    restoredEnd: await readRestoredEnd(tx, row.started_at_ms),
    script: { code: stored.code ?? '', startedAtMs: row.started_at_ms, ...fixed },
  };
}

interface NamedFunctions {
  readonly picked: PickedFunctions;
  readonly used: readonly FunctionPath[];
}

async function writeFixed(
  tx: StepTx<ScriptsScope>,
  parts: StepParts,
  scriptID: string,
  code: NamedFunctions,
) {
  const named = new Set(code.used.map((path) => `${path.area}.${path.name}`));

  for (const clash of code.picked.clashes) {
    parts.log('scripts.name_clash', { path: clash.path, count: clash.operations.length }, 'warn');
  }

  // Each with its place, because an upgrade may give the operation's tool another name.
  const functions = [
    ...[...code.picked.functions].flatMap(([path, listing]) =>
      named.has(path) ? [{ operation: listing.operation, ...toFunctionPath(path) }] : [],
    ),
    ...[HELP_FUNCTION, SHOW_FUNCTION].flatMap((path) =>
      named.has(path) ? [{ operation: path, ...toFunctionPath(path) }] : [],
    ),
  ];

  const fixed = { zone: await parts.readZone(tx.wired), functions, seed: tx.newID() };

  await tx.append({
    kind: SCRIPT_KINDS.fixed,
    subject: { type: SCRIPT_SUBJECT_TYPE, id: scriptID },
    clear: fixed,
  });

  return fixed;
}

const FIRST_RETRY_MS = 5000;
const LONGEST_RETRY_MS = 5 * 60 * 1000;

// Waits for a sandbox, and holds none of the time against the script.
async function runRetry(
  parts: StepParts,
  step: Step<ScriptsScope>,
  messages: readonly Message[],
  why: string,
): Promise<StepEnd> {
  const scriptID = step.thread.id;
  const tries = parts.retries.get(scriptID) ?? 0;

  parts.retries.set(scriptID, tries + 1);

  await step.commit((tx) => writeTaken(tx, parts, messages));

  parts.watch.setPhase(scriptID, { kind: 'waits', why, isForUser: true });
  parts.watch.settle(scriptID);

  return { nextAtMs: parts.clock.now() + Math.min(FIRST_RETRY_MS * 2 ** tries, LONGEST_RETRY_MS) };
}

// Whether the script began any action, also one that it never heard the end of.
async function readHasActed(tx: StepTx<ScriptsScope>, scriptID: string): Promise<boolean> {
  const ended = await tx.readEndedActions({ type: SCRIPT_SUBJECT_TYPE, id: scriptID });
  const open = await tx.readOpenActionCounts(SCRIPT_SUBJECT_TYPE);

  return ended.length > 0 || (open.get(scriptID) ?? 0) > 0;
}

function toScriptEnd(end: End): ScriptEnd {
  return match(end)
    .returnType<ScriptEnd>()
    .with({ kind: 'returned' }, (returned) => ({ state: 'returned', result: returned.value }))
    .with({ kind: 'threw' }, (threw) => ({ state: 'threw', why: threw.reason }))
    .exhaustive();
}
