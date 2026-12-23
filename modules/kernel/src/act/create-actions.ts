import invariant from 'tiny-invariant';
import type {
  Actions,
  KernelReadTx,
  KernelWriteTx,
  PolicyCheck,
  PolicyCheckRequest,
} from '../kernel-parts.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { ActionID, ActionResult, DescriptionField, Question } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { createOnceFlights } from './create-once-flights.ts';
import type { OnceFlights } from './create-once-flights.ts';
import { drawDescription } from './draw-description.ts';
import { judgeAction } from './judge-action.ts';
import type { Judgement } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import { parseSummary } from './parse-summary.ts';
import { PolicyFaultError } from './policy-fault-error.ts';
import { readActionResult } from './read-action-result.ts';
import { readActionView } from './read-action-view.ts';
import { readFoundAction } from './read-found-action.ts';
import { readImpact } from './read-impact.ts';
import type { OnceKey } from './read-once-replay.ts';
import { readReply } from './read-reply.ts';
import { resumeAction } from './resume-action.ts';
import { runAct } from './run-act.ts';
import { runCheck } from './run-check.ts';
import type { ActDeps, ActRequest } from './types.ts';
import { writeForget } from './write-forget.ts';
import { ActionStoppedError } from './write-new-action.ts';
import { writeRuled } from './write-ruled.ts';
import { writeSettled } from './write-settled.ts';

export interface KernelActions extends Actions {
  readonly act: (request: ActRequest) => ReturnType<typeof runAct>;

  // What the action under the key became, or null when none began. The signal ends a wait for one
  // that runs now.
  readonly findAction: (key: OnceKey, signal: AbortSignal) => Promise<ActionResult | null>;
}

export function createActions(deps: ActDeps): KernelActions {
  const flights = createOnceFlights();

  const readFound = (key: OnceKey, signal: AbortSignal) =>
    readFoundAction(deps, flights, key, signal);

  const readFoundReply = async (
    key: OnceKey,
    signal: AbortSignal,
  ): Promise<ActionResult | null> => {
    const found = await readFound(key, signal);

    return found === null ? null : readReply(deps, found);
  };

  return {
    act: (request) => deps.context.acts.track(runAnswered(deps, flights, request)),
    findAction: readFoundReply,
    resume: (request) => deps.context.acts.track(resumeAction(deps, request)),
    readPlaces: async (ktx, actionID) => {
      const view = await readActionView(deps, ktx, actionID);

      const installed = view === null ? undefined : deps.context.operations.get(view.operation);

      const parsed =
        installed === undefined || view?.input.kind !== 'present'
          ? null
          : parseActInput(installed.operation, view.input.value);

      if (view === null || installed === undefined || parsed?.kind !== 'parsed') {
        return null;
      }

      const read = await readImpact(deps, ktx.tx, {
        installed,
        origin: { actor: view.actor, cause: view.cause },
        value: parsed.value,
      });

      return read.kind === 'failed'
        ? null
        : { destinations: read.impact.destinations, contacts: read.impact.contacts };
    },
    readKeptWords: async (ktx, actionID) => {
      const kept = await readKeptWords(deps, ktx, actionID);

      return kept.kind === 'failed'
        ? null
        : [kept.value.sentence, ...kept.value.fields.map((line) => readLine(line))].join('\n');
    },
    redraw: async (ktx, actionID, input, reads) => {
      const view = await readActionView(deps, ktx, actionID);

      invariant(view !== null, `the action ${actionID} does not exist`);

      const installed = deps.context.operations.get(view.operation);

      if (installed === undefined) {
        return readKeptWords(deps, ktx, actionID);
      }

      const parsed = parseActInput(installed.operation, input);

      if (parsed.kind === 'invalid') {
        return { kind: 'failed' };
      }

      // Worked out anew, so a card about places that have changed since is stale.
      const read = await readImpact(deps, ktx.tx, {
        installed,
        origin: { actor: view.actor, cause: view.cause },
        value: parsed.value,
      });

      if (read.kind === 'failed') {
        return { kind: 'failed' };
      }

      const drawn = await drawDescription(deps, ktx.tx, {
        installed,
        value: parsed.value,
        cardContacts: read.cardContacts,
      });

      reads?.push(...drawn.reads);

      return drawn.description;
    },
    readRaised: async (ktx, eventID) => {
      const read = await deps.context.log.readPayload(ktx.tx, eventID);

      if (read.kind !== 'present') {
        return null;
      }

      const payload = QUESTION_SCHEMAS.raisedPayload.safeParse(read.payload);
      const text = payload.success ? payload.data.descriptionJSON : undefined;

      if (text === undefined) {
        return null;
      }

      const description = QUESTION_SCHEMAS.description.safeParse(JSON.parse(text));

      return description.success ? description.data : null;
    },
    readInput: async (ktx, actionID) => {
      const view = await readActionView(deps, ktx, actionID);

      invariant(view !== null, `the action ${actionID} does not exist`);

      if (view.input.kind === 'erased') {
        return { kind: 'erased' };
      }

      if (view.input.kind === 'damaged') {
        return {
          kind: 'unreadable',
          detail: `the held input could not be opened: ${view.input.detail}`,
        };
      }

      const installed = deps.context.operations.get(view.operation);

      if (installed === undefined) {
        return { kind: 'gone', detail: `${view.operation} is not installed in this host` };
      }

      return {
        kind: 'present',
        input: view.input.value,
        parse: (value) => {
          const parsed = parseActInput(installed.operation, value);

          return parsed.kind === 'parsed'
            ? { ok: true, value: parsed.plain }
            : { ok: false, issues: parsed.issues };
        },
      };
    },
    checkEdited: async (ktx, actionID, input) => {
      const view = await readActionView(deps, ktx, actionID);

      const installed = view === null ? undefined : deps.context.operations.get(view.operation);

      if (view === null || installed === undefined) {
        return null;
      }

      const parsed = parseActInput(installed.operation, input);

      if (parsed.kind === 'invalid') {
        return parsed;
      }

      const checked = await runCheck(deps, ktx.tx, {
        installed,
        origin: { actor: view.actor, cause: view.cause },
        value: parsed.value,
      });

      if (checked === null || checked.kind === 'invalid') {
        return checked;
      }

      if (checked.kind === 'failed') {
        return { kind: 'failed', actionID, reason: checked.reason };
      }

      return {
        kind: 'refused',
        actionID,
        refusal: checked.refusal,
        ...(checked.sentence === undefined ? {} : { sentence: checked.sentence }),
      };
    },
    readResult: (ktx, actionID) => readActionResult(deps, ktx, actionID),
    checkPolicy: (ktx, request) => checkPolicy(deps, ktx, request),
    readAction: (ktx, actionID) => readActionView(deps, ktx, actionID),
    featureWriteTx: (ktx, feature, touched) =>
      buildFeatureWriteTx(
        ktx.tx,
        buildTxScope(
          { env: deps.env, log: deps.context.log, ids: deps.context.ids },
          {
            feature,
            actorID: `system/${feature}`,
            nowMs: ktx.nowMs,
            reads: touched?.reads ?? null,
            writes: touched?.writes ?? null,
          },
        ),
      ),
    featureReadTx: (ktx, feature) =>
      buildFeatureReadTx(
        ktx.tx,
        buildTxScope(
          { env: deps.env, log: deps.context.log, ids: deps.context.ids },
          {
            feature,
            actorID: `system/${feature}`,
            nowMs: ktx.nowMs,
            reads: null,
            writes: null,
          },
        ),
      ),
    forget: (ktx, request) => writeForget(deps, ktx, request),
    settle: async (ktx, actionID, result, reads) => {
      invariant(
        result.kind !== 'invalid' &&
          result.kind !== 'unreachable' &&
          result.kind !== 'stopped' &&
          result.kind !== 'diverged',
        `a ${result.kind} result is never recorded`,
      );

      await writeSettled(ktx, actionID, result, reads ?? []);
    },
  };
}

async function runAnswered(
  deps: ActDeps,
  flights: OnceFlights,
  request: ActRequest,
): Promise<ActionResult> {
  const result = await runAct(deps, flights, request);

  return readReply(deps, result);
}

// The sentence and plain lines an action was described with as it ran, for one whose operation has
// gone since. Nothing redraws them, so their version names the event that keeps them.
async function readKeptWords(
  deps: ActDeps,
  ktx: KernelReadTx | KernelWriteTx,
  actionID: ActionID,
): Promise<Question['description']> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('described_event_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  const eventID = row?.described_event_id ?? null;

  if (eventID === null) {
    return { kind: 'failed' };
  }

  const read = await deps.context.log.readPayload(ktx.tx, eventID);

  const words = parseSummary(read);

  return words === null
    ? { kind: 'failed' }
    : { kind: 'drawn', value: words, version: `kept/${eventID}` };
}

function readLine(field: DescriptionField): string {
  return 'value' in field ? `${field.label}: ${field.value}` : field.label;
}

// Asks the policy again for an action already recorded, before a send's next attempt, and records
// the ruling. An input since forgotten gives none. A stop, a policy that breaks and a failed impact
// all throw, so the caller's transaction rolls back.
async function checkPolicy(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: PolicyCheckRequest,
): Promise<PolicyCheck> {
  const judged = await readJudgement(deps, ktx, request);

  if (judged.kind !== 'ruled') {
    return judged;
  }

  const checked: PolicyCheck = {
    kind: 'ruled',
    ruling: judged.ruling,
    destinations: judged.impact.destinations,
    contacts: judged.impact.contacts,
  };

  if (request.isLook === true && judged.ruling.kind !== 'deny') {
    return checked;
  }

  const position = await ktx.db
    .selectFrom('kernel_rulings')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('action_id', '=', request.actionID)
    .executeTakeFirstOrThrow();

  await writeRuled(ktx, {
    actionID: request.actionID,
    position: position.count,
    check: request.check.kind,
    phase: 'commit',
    ruling: judged.ruling,
    contacts: judged.impact.contacts,
    copies: judged.cardContacts.reads,
    routine: false,
    ...(request.found === undefined ? {} : { destination: request.found.destination }),
  });

  return checked;
}

async function readJudgement(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: PolicyCheckRequest,
): Promise<Extract<Judgement, { kind: 'ruled' }> | Exclude<PolicyCheck, { kind: 'ruled' }>> {
  const view = await readActionView(deps, ktx, request.actionID);

  const installed = view === null ? undefined : deps.context.operations.get(view.operation);

  if (view === null || installed === undefined || view.input.kind !== 'present') {
    return { kind: 'unusable-input', reason: 'the action or its input is gone' };
  }

  const parsed = parseActInput(installed.operation, view.input.value);

  if (parsed.kind === 'invalid') {
    return { kind: 'unusable-input', reason: 'the stored input no longer parses' };
  }

  const judged = await judgeAction(deps, ktx.tx, ktx.wired, {
    installed,
    actor: view.actor,
    cause: view.cause,
    onlyUses: view.onlyUses,
    presence: null,
    value: parsed.value,
    inputDigest: buildInputDigest(installed.name, parsed.plain, deps.env.fingerprint),
    check: request.check,
    signal: deps.context.signal,
    marks: request.marks,
    ...(request.found === undefined ? {} : { found: request.found }),
  });

  if (judged.kind === 'failed' && judged.hasBadPlace === true) {
    return { kind: 'bad-place', reason: judged.reason };
  }

  if (judged.kind === 'stopped') {
    throw new ActionStoppedError();
  }

  if (judged.kind === 'failed') {
    throw new PolicyFaultError(judged.reason);
  }

  if (judged.isFault) {
    throw new PolicyFaultError(judged.ruling.reason.text);
  }

  return judged;
}
