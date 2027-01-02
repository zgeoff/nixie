import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { withActorLifetime } from '../actors/with-actor-lifetime.ts';
import { readActorHold } from '../holds/read-actor-hold.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import type { ActionID, ActionResult } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { CALLED_OFF_REASON, CUT_OFF_REASON, FORGOTTEN_REASON } from './constants.ts';
import type { CauseRun } from './create-cause-grants.ts';
import type { OnceFlight, OnceFlights } from './create-once-flights.ts';
import { isRoutine } from './is-routine.ts';
import { judgeAction } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import { readActionResult } from './read-action-result.ts';
import { readFoundAction } from './read-found-action.ts';
import { readOnceReplay } from './read-once-replay.ts';
import { readStoppedCause } from './read-stopped-cause.ts';
import { runCheck } from './run-check.ts';
import { runOutside } from './run-outside.ts';
import { runPrepare } from './run-prepare.ts';
import { runUnderKey } from './run-under-key.ts';
import type { ActDeps, ActRequest } from './types.ts';
import { writeClaim } from './write-claim.ts';
import { ActionStoppedError, writeNewAction } from './write-new-action.ts';
import type { NewAction, RunOutside } from './write-new-action.ts';

// One action, start to end: parse, what the caller's key already did, the operation's own check,
// impact and policy before prepare, prepare outside any transaction, then the commit. A check that
// refuses asks nobody, and a deny or ask never prepares.
export async function runAct(
  deps: ActDeps,
  flights: OnceFlights,
  request: ActRequest,
): Promise<ActionResult> {
  if (deps.context.actors.isRetired(request.actor.id)) {
    return { kind: 'revoked', cause: { type: 'kernel.actor', id: request.actor.id } };
  }

  const installed = deps.context.operations.get(request.operation);

  // One that has gone begins nothing new, and a repeat still hears what the first became.
  if (installed === undefined) {
    const found =
      request.once === null
        ? null
        : await readFoundAction(
            deps,
            flights,
            {
              key: { operation: request.operation, once: request.once },
              asker: request,
            },
            buildSignal(deps, request),
          );

    return found ?? { kind: 'unreachable', operation: request.operation };
  }

  const input = parseActInput(installed.operation, request.input);

  if (input.kind === 'invalid') {
    return { kind: 'invalid', issues: input.issues };
  }

  if (deps.context.signal.aborted || request.signal?.aborted === true) {
    return { kind: 'stopped', hasBegun: false };
  }

  const run = deps.context.grants.startRun();

  try {
    return await runStarted(deps, flights, {
      request,
      installed,
      value: input.value,
      plain: input.plain,
      inputDigest: buildInputDigest(installed, input.plain, deps.env.fingerprint),
      signal: buildSignal(deps, request, run.signal),
      run,
    });
  } finally {
    run.end();
  }
}

function buildSignal(
  deps: ActDeps,
  request: ActRequest,
  forgotten: AbortSignal | null = null,
): AbortSignal {
  return AbortSignal.any([
    deps.context.signal,
    deps.context.grants.signalFor(withActorLifetime(request.actor.id, request.cause)),
    ...(request.signal === null ? [] : [request.signal]),
    ...(forgotten === null ? [] : [forgotten]),
  ]);
}

// The parsed request, before the action is recorded.
interface Keyed {
  readonly request: ActRequest;
  readonly installed: InstalledOperation;
  readonly value: unknown;
  readonly plain: NewAction['plain'];
  readonly inputDigest: string;
  readonly signal: AbortSignal;
  readonly run: CauseRun;
}

// Waiting for another call under the key ends only on a stop.
async function runStarted(
  deps: ActDeps,
  flights: OnceFlights,
  keyed: Keyed,
): Promise<ActionResult> {
  const request = keyed.request;
  const installed = keyed.installed;
  const signal = keyed.signal;
  const inputDigest = keyed.inputDigest;
  const once = request.once;

  if (once === null) {
    return runNew(deps, keyed, null);
  }

  const key = { operation: installed.name, once };

  const ran = await runUnderKey(flights, key, buildSignal(deps, request), async (flight) => {
    const replay = await deps.context.read((ktx) =>
      readOnceReplay(deps, ktx, key, {
        inputDigest,
        asker: request,
        acceptsMarkedOutput: request.acceptsMarkedOutput === true,
      }),
    );

    return match(replay)
      .with({ kind: 'none' }, () => runNew(deps, keyed, flight))
      .with({ kind: 'unsettled' }, (unsettled) =>
        Promise.resolve<ActionResult>({
          kind: 'failed',
          actionID: unsettled.actionID,
          reason: CUT_OFF_REASON,
        }),
      )
      .with({ kind: 'result' }, (found) =>
        readLatest(deps, found.result, pickWaitMs(request, installed), signal),
      )
      .exhaustive();
  });

  return ran.kind === 'ran' ? ran.result : readStop(deps, request);
}

async function runNew(
  deps: ActDeps,
  keyed: Keyed,
  flight: OnceFlight | null,
): Promise<ActionResult> {
  const request = keyed.request;
  const installed = keyed.installed;
  const signal = keyed.signal;

  const standing = await deps.context.read(async (ktx) => {
    const stopped = await readStoppedCause(ktx, withActorLifetime(request.actor.id, request.cause));

    const unbound = await readActorHold(ktx, deps.context, {
      actorID: request.actor.id,
      cause: request.cause,
    });

    return { stopped, unbound };
  });

  if (standing.stopped !== null) {
    return { kind: 'revoked', cause: standing.stopped };
  }

  // Nothing is recorded, so the call can be made again once the lookup names the actor.
  if (standing.unbound !== null) {
    return { kind: 'stopped', hasBegun: false };
  }

  // An action under a key takes its ID before any of the operation's code runs, so a call from
  // inside it that repeats the key hears which action it would wait on.
  const actionID = flight === null ? null : toTagged<ActionID>(deps.context.ids.uuid());

  if (flight !== null) {
    flight.actionID = actionID;

    if (actionID !== null) {
      keyed.run.claim(actionID);
    }
  }

  const common = {
    ...keyed,
    actionID,
    askedAtMs: deps.context.clock.now(),
    ruled: null,
    claimed: null,
  };

  // Most operations declare no check, so skip the read that would only learn that, unless a
  // service checks every input.
  const checked =
    installed.operation.check === undefined && deps.context.inputChecks.length === 0
      ? null
      : await deps.context.read((ktx) =>
          runCheck(deps, ktx.tx, {
            installed,
            asker: request,
            sent: keyed.plain,
            value: keyed.value,
          }),
        );

  if (checked?.kind === 'invalid') {
    return checked;
  }

  if (checked !== null) {
    return writeActionOrStop(deps, { ...common, routine: false, before: checked });
  }

  const judged = await deps.context.read((ktx) =>
    judgeAction(deps, ktx, deps.env.wired.wireRead(ktx.tx), {
      installed,
      asker: request,
      presence: request.presence,
      value: keyed.value,
      inputDigest: keyed.inputDigest,
      check: { kind: 'new' },
      signal,
      marks: null,
    }),
  );

  if (judged.kind === 'stopped') {
    return readStop(deps, request);
  }

  const routine = isRoutine(request, judged, installed.isLook === true);

  if (judged.kind === 'failed') {
    return writeActionOrStop(deps, { ...common, routine, before: judged });
  }

  const action = { ...common, routine, ruled: judged };

  if (judged.ruling.kind !== 'allow') {
    return writeActionOrStop(deps, {
      ...action,
      before: { ...judged, prepared: null },
    });
  }

  // Only an action under a key, whose prepare may reach outside, records its start before the
  // prepare runs, so a crash in it is never run again.
  const claimed =
    request.once !== null && installed.operation.prepare !== undefined
      ? await writeClaim(deps, action)
      : null;

  if (claimed?.kind === 'replayed') {
    return claimed.result;
  }

  const prepared = await runPrepare(deps, {
    installed,
    asker: request,
    value: keyed.value,
    signal,
    isClaimed: false,
  });

  if (prepared.kind === 'stopped') {
    return writeCalledOff(deps, { ...action, claimed }, prepared.hasBegun);
  }

  const result = await writeActionOrStop(deps, {
    ...action,
    claimed,
    before: { ...judged, prepared },
  });

  return readOutcomeOnce(deps, result, pickWaitMs(request, installed), signal);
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
    asker: action.request,
    inputDigest: action.inputDigest,
    presence: action.request.presence,
    signal: action.signal,
  });
}

// Record a stopped cause as revoked, and a caller that gave up as called off. A host
// that stops leaves its claim for the next start to settle.
async function writeCalledOff(
  deps: ActDeps,
  action: Omit<NewAction, 'before'>,
  hasBegun: boolean,
): Promise<ActionResult> {
  if (deps.context.signal.aborted) {
    return { kind: 'stopped', hasBegun };
  }

  const cause = await deps.context.read((ktx) =>
    readStoppedCause(ktx, withActorLifetime(action.request.actor.id, action.request.cause)),
  );

  if (cause !== null) {
    return writeActionOrStop(deps, { ...action, before: { kind: 'revoked', cause } });
  }

  if (action.run.signal.aborted && action.claimed !== null) {
    return { kind: 'failed', actionID: action.claimed.actionID, reason: FORGOTTEN_REASON };
  }

  if (action.claimed !== null) {
    await writeActionOrStop(deps, {
      ...action,
      before: { kind: 'failed', reason: CALLED_OFF_REASON, reads: [] },
    });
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

// A stop of the cause is final, so it answers revoked; any other stop leaves the call to be made
// again.
async function readStop(deps: ActDeps, request: ActRequest): Promise<ActionResult> {
  const cause = deps.context.signal.aborted
    ? null
    : await deps.context.read((ktx) =>
        readStoppedCause(ktx, withActorLifetime(request.actor.id, request.cause)),
      );

  return cause === null ? { kind: 'stopped', hasBegun: false } : { kind: 'revoked', cause };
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

// A repeat of a settled action waits for a send as the first call did, and takes the late notice,
// so the caller hears the result once.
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

  // The caller has the result, so a commit that fails leaves the notice, and the caller's thread
  // hears the result twice at worst.
  await deps.context.write((ktx) => deps.parts().notices.take(ktx, actionID)).catch(() => null);

  return latest;
}
