import invariant from 'tiny-invariant';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { ActionResult } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { isRoutine } from './is-routine.ts';
import { judgeAction } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import { pickJournalRefusal } from './pick-journal-refusal.ts';
import { readActionResult } from './read-action-result.ts';
import { readJournalReplay } from './read-journal-replay.ts';
import { readOnceReplay } from './read-once-replay.ts';
import { readStoppedCause } from './read-stopped-cause.ts';
import { runCheck } from './run-check.ts';
import { runOutside } from './run-outside.ts';
import { runPrepare } from './run-prepare.ts';
import type { ActDeps, ActRequest } from './types.ts';
import { writeClaim } from './write-claim.ts';
import { ActionStoppedError, writeNewAction } from './write-new-action.ts';
import type { NewAction, RunOutside } from './write-new-action.ts';

// One action, start to end: parse, a journal replay, the operation's own check, impact and policy before prepare, prepare
// outside any transaction, then the commit. A deny or ask never prepares.
export async function runAct(deps: ActDeps, request: ActRequest): Promise<ActionResult> {
  const installed = deps.context.operations.get(request.operation);

  if (installed === undefined) {
    return { kind: 'unreachable', operation: request.operation };
  }

  const journalRefusal =
    request.journal === null || request.isOnce ? null : pickJournalRefusal(installed);

  if (journalRefusal !== null) {
    return { kind: 'invalid', issues: [{ path: [], message: journalRefusal }] };
  }

  const input = parseActInput(installed.operation, request.input);

  if (input.kind === 'invalid') {
    return { kind: 'invalid', issues: input.issues };
  }

  const signal = AbortSignal.any([
    deps.context.signal,
    deps.context.grants.signalFor(request.cause),
    ...(request.signal === null ? [] : [request.signal]),
  ]);

  if (deps.context.signal.aborted || request.signal?.aborted === true) {
    return { kind: 'stopped', hasBegun: false };
  }

  const inputDigest = buildInputDigest(installed.name, input.plain, deps.env.fingerprint);
  const journal = request.journal;

  if (journal !== null) {
    const replay = await deps.context.read((ktx) =>
      request.isOnce
        ? readOnceReplay(deps, ktx, journal, inputDigest)
        : readJournalReplay(deps, ktx, journal, inputDigest),
    );

    if (replay !== null) {
      return request.isOnce
        ? readLatest(deps, replay, pickWaitMs(request, installed), signal)
        : replay;
    }
  }

  const stopped = await deps.context.read((ktx) => readStoppedCause(ktx, request.cause));

  if (stopped !== null) {
    return { kind: 'revoked', cause: stopped };
  }

  const askedAtMs = deps.context.clock.now();

  const common = {
    request,
    installed,
    value: input.value,
    plain: input.plain,
    inputDigest,
    askedAtMs,
    signal,
    claimed: null,
  };

  const checked = await deps.context.read((ktx) =>
    runCheck(deps, ktx.tx, {
      installed,
      actor: request.actor,
      cause: request.cause,
      value: input.value,
    }),
  );

  if (checked?.kind === 'invalid') {
    return checked;
  }

  if (checked !== null) {
    return writeActionOrStop(deps, { ...common, routine: false, before: checked });
  }

  const judged = await deps.context.read((ktx) =>
    judgeAction(deps, ktx.tx, deps.env.wired.wireRead(ktx.tx), {
      installed,
      actor: request.actor,
      cause: request.cause,
      onlyUses: request.onlyUses,
      presence: request.presence,
      value: input.value,
      inputDigest,
      check: { kind: 'new' },
      signal,
      marks: null,
    }),
  );

  if (judged.kind === 'stopped') {
    return readStop(deps, request);
  }

  const action = { ...common, routine: isRoutine(request, judged) };

  if (judged.kind === 'failed') {
    return writeActionOrStop(deps, { ...action, before: judged });
  }

  if (judged.ruling.kind !== 'allow') {
    return writeActionOrStop(deps, {
      ...action,
      before: { kind: 'ruled', ruling: judged.ruling, uses: judged.impact.uses, prepared: null },
    });
  }

  const claimed =
    request.isOnce && installed.operation.prepare !== undefined
      ? await writeClaim(deps, action)
      : null;

  if (claimed?.kind === 'replayed') {
    return claimed.result;
  }

  const prepared = await runPrepare(deps, {
    installed,
    actor: request.actor,
    cause: request.cause,
    value: input.value,
    signal,
    isClaimed: false,
  });

  if (prepared.kind === 'stopped') {
    return writeCalledOff(deps, { ...action, claimed }, prepared.hasBegun);
  }

  const result = await writeActionOrStop(deps, {
    ...action,
    claimed,
    before: { kind: 'ruled', ruling: judged.ruling, uses: judged.impact.uses, prepared },
  });

  return readOutcomeOnce(deps, result, pickWaitMs(request, installed), signal);
}

// A repeat of a settled call: waits for a send as the first call did, and takes the late notice, so
// the thread hears the result once.
async function readLatest(
  deps: ActDeps,
  result: ActionResult,
  waitMs: number,
  signal: AbortSignal,
): Promise<ActionResult> {
  const latest = await readOutcomeOnce(deps, result, waitMs, signal);

  if (
    latest !== result ||
    latest.kind === 'asked' ||
    latest.kind === 'sending' ||
    !('actionID' in latest)
  ) {
    return latest;
  }

  const actionID = latest.actionID;

  await deps.context.write((ktx) => deps.parts().notices.take(ktx, actionID));

  return latest;
}

// A caller may wait a little for a send's outcome, so a quick send answers as sent.
async function readOutcomeOnce(
  deps: ActDeps,
  result: ActionResult,
  waitMs: number,
  signal: AbortSignal,
): Promise<ActionResult> {
  if (result.kind !== 'sending' || waitMs <= 0) {
    return result;
  }

  // The action has committed: a wait that fails still answers with what committed.
  const outcome = await deps
    .parts()
    .sends.waitForOutcome(result.sendID, waitMs, signal)
    .catch(() => null);

  if (outcome === null) {
    return result;
  }

  // The caller has the result, so its thread needs no notice of it. A commit that fails leaves the
  // notice, and the thread hears the result twice at worst.
  return deps.context
    .write(async (ktx) => {
      await deps.parts().notices.take(ktx, result.actionID);

      return readActionResult(deps, ktx, result.actionID);
    })
    .catch(() => result);
}

function pickWaitMs(request: ActRequest, installed: InstalledOperation): number {
  return request.waitForOutcomeMs ?? installed.operation.send?.waitMs ?? 0;
}

async function writeActionOrStop(deps: ActDeps, action: NewAction): Promise<ActionResult> {
  let written: ActionResult | RunOutside;

  try {
    written = await writeNewAction(deps, action);
  } catch (error) {
    if (error instanceof ActionStoppedError) {
      return writeCalledOff(deps, action, hasPrepared(action));
    }

    throw error;
  }

  if (written.kind !== 'run-outside') {
    return written;
  }

  const outside = action.installed.outside;

  invariant(outside !== null, 'only an operation with outside work runs outside');

  return runOutside(deps, {
    actionID: written.actionID,
    installed: action.installed,
    outside,
    value: action.value,
    actor: action.request.actor,
    cause: action.request.cause,
    presence: action.request.presence,
    signal: action.signal,
  });
}

const CALLED_OFF = 'this was called off while it ran, so part of it may have happened';

// The prepare began and was called off. While the host stands it records why, so activity shows work
// that may have reached outside; a host that stops leaves its claim for the next start to settle.
async function writeCalledOff(
  deps: ActDeps,
  action: Omit<NewAction, 'before'>,
  hasBegun: boolean,
): Promise<ActionResult> {
  if (deps.context.signal.aborted) {
    return { kind: 'stopped', hasBegun };
  }

  const cause = await deps.context.read((ktx) => readStoppedCause(ktx, action.request.cause));

  if (cause !== null) {
    return writeActionOrStop(deps, { ...action, before: { kind: 'revoked', cause } });
  }

  if (action.claimed !== null) {
    await writeActionOrStop(deps, { ...action, before: { kind: 'failed', reason: CALLED_OFF } });
  }

  return { kind: 'stopped', hasBegun };
}

// An operation with no prepare does nothing outside the store, so a stop at its commit look leaves
// nothing behind.
function hasPrepared(action: NewAction): boolean {
  return (
    action.before.kind === 'ruled' &&
    action.before.prepared !== null &&
    action.installed.operation.prepare !== undefined
  );
}

// A stop of the cause is final, so it answers revoked; any other stop leaves the call to be made again.
async function readStop(deps: ActDeps, request: ActRequest): Promise<ActionResult> {
  const cause = deps.context.signal.aborted
    ? null
    : await deps.context.read((ktx) => readStoppedCause(ktx, request.cause));

  return cause === null ? { kind: 'stopped', hasBegun: false } : { kind: 'revoked', cause };
}
