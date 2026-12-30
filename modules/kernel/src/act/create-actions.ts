import { isRecord } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type {
  Actions,
  DrawnCard,
  KernelReadTx,
  KernelWriteTx,
  PolicyCheck,
  PolicyCheckRequest,
} from '../kernel-parts.ts';
import { parseJSONText } from '../questions/decisions/parse-json-text.ts';
import { parseQuestionPayload } from '../questions/parse-question-payload.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import { buildTxScope } from '../transactions/build-tx-scope.ts';
import type { ActionID, ActionResult, Question } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { ACTION_SECRET_HELD } from './constants.ts';
import { createOnceFlights } from './create-once-flights.ts';
import type { OnceFlights } from './create-once-flights.ts';
import { drawDescription } from './draw-description.ts';
import { judgeAction } from './judge-action.ts';
import type { Judgement } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import { parseActionPayload } from './parse-action-payload.ts';
import { parseOrNull } from './parse-or-null.ts';
import { parseSummary } from './parse-summary.ts';
import { PolicyFaultError } from './policy-fault-error.ts';
import { readActionFacts } from './read-action-facts.ts';
import { readActionResult } from './read-action-result.ts';
import { readActionView } from './read-action-view.ts';
import { readFoundAction } from './read-found-action.ts';
import type { FindRequest } from './read-found-action.ts';
import { readHeldSecret } from './read-held-secret.ts';
import { readImpact } from './read-impact.ts';
import { readReply } from './read-reply.ts';
import { resumeAction } from './resume-action.ts';
import { runAct } from './run-act.ts';
import { runCheck } from './run-check.ts';
import type { ActDeps, ActRequest, EditedCheck } from './types.ts';
import { writeAnsweredAsk } from './write-answered-ask.ts';
import { writeForget } from './write-forget.ts';
import { ActionStoppedError } from './write-new-action.ts';
import { writeRuled } from './write-ruled.ts';
import { writeSettled } from './write-settled.ts';

export interface KernelActions extends Actions {
  readonly act: (request: ActRequest) => ReturnType<typeof runAct>;

  // What the action under the key became, or null when none began. The signal ends a wait for one
  // that runs now.
  readonly findAction: (request: FindRequest, signal: AbortSignal) => Promise<ActionResult | null>;
}

const UNDRAWN: DrawnCard = { description: { kind: 'failed' }, contacts: null };

export function createActions(deps: ActDeps): KernelActions {
  const flights = createOnceFlights();

  const readFoundReply = async (
    request: FindRequest,
    signal: AbortSignal,
  ): Promise<ActionResult | null> => {
    const found = await readFoundAction(deps, flights, request, signal);

    return found === null ? null : readReply(deps, found);
  };

  return {
    act: (request) => deps.context.acts.track(runAnswered(deps, flights, request)),
    findAction: readFoundReply,
    resume: (request) => deps.context.acts.track(resumeAction(deps, request)),
    redraw: async (ktx, actionID, input) => {
      const view = await readActionView(deps, ktx, actionID);

      invariant(view !== null, `the action ${actionID} does not exist`);

      const installed = deps.context.operations.get(view.operation);

      if (installed === undefined) {
        const description = await readKeptWords(deps, ktx, actionID);

        return { description, contacts: null };
      }

      const parsed = parseActInput(installed.operation, input);

      if (parsed.kind === 'invalid') {
        return UNDRAWN;
      }

      // Worked out anew, so a card about places that have changed since is stale.
      const read = await readImpact(deps, ktx, {
        installed,
        asker: view,
        value: parsed.value,
      });

      if (read.kind === 'failed') {
        return UNDRAWN;
      }

      const drawn = await drawDescription(deps, ktx.tx, {
        actionID,
        installed,
        asker: view,
        value: parsed.value,
        cardContacts: read.cardContacts,
      });

      return {
        description: drawn.description,
        contacts: read.impact.contacts,
      };
    },
    readRaised: async (ktx, eventID) => {
      const read = await deps.context.log.readPayload(ktx.tx, eventID);

      if (read.kind !== 'present') {
        return null;
      }

      const payload = parseOrNull(() =>
        parseQuestionPayload('kernel.question-raised', read.payload),
      );

      const text = payload?.descriptionJSON;

      if (text === undefined) {
        return null;
      }

      return parseJSONText(text, QUESTION_SCHEMAS.description);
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

      const input =
        (installed.operation.secret?.input?.length ?? 0) === 0
          ? { kind: 'present' as const, value: view.input.value }
          : await readHeldInput(deps, ktx, actionID, view.input.value);

      if (input.kind !== 'present') {
        return input;
      }

      return {
        kind: 'present',
        input: input.value,
        parse: (value) => {
          const parsed = parseActInput(installed.operation, value);

          return parsed.kind === 'parsed'
            ? { ok: true, value: parsed.plain }
            : { ok: false, issues: parsed.issues };
        },
      };
    },
    dropHeldSecret: async (ktx, actionID, actorID) => {
      const log = deps.context.log;

      const held = await readHeldSecret(log, ktx, actionID);

      if (held !== undefined) {
        await log.erase(
          ktx.tx,
          { eventID: held.eventID },
          { actorID, atMs: ktx.nowMs, why: 'dropped' },
        );
      }
    },
    checkEdited: async (ktx, actionID, input, reads) => {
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
        asker: view,
        sent: parsed.plain,
        value: parsed.value,
      });

      if (checked === null || checked.kind === 'invalid') {
        return checked;
      }

      reads?.push(...checked.reads);

      return match(checked)
        .returnType<EditedCheck>()
        .with({ kind: 'failed' }, (failed) => ({
          kind: failed.kind,
          actionID,
          reason: failed.reason,
        }))
        .with({ kind: 'refused' }, (refused) => ({
          kind: refused.kind,
          actionID,
          refusal: refused.refusal,
          ...(refused.sentence === undefined ? {} : { sentence: refused.sentence }),
        }))
        .exhaustive();
    },
    readResult: (ktx, actionID) => readActionResult(deps, ktx, actionID),
    checkPolicy: (ktx, request) => checkPolicy(deps, ktx, request),
    readAction: (ktx, actionID) => readActionView(deps, ktx, actionID),
    readActionFacts: (ktx, actionID) => readActionFacts(ktx, actionID),
    tellRejected: (ktx, marks, rejected) =>
      writeAnsweredAsk(deps, ktx, marks, { ...rejected, given: { choice: 'reject' } }),
    featureWriteTx: (ktx, feature, recording) =>
      buildFeatureWriteTx(
        ktx.tx,
        buildTxScope(
          { env: deps.env, log: deps.context.log, ids: deps.context.ids },
          {
            feature,
            actorID: `system/${feature}`,
            nowMs: ktx.nowMs,
            reads: recording?.reads ?? null,
            writes: recording?.writes ?? null,
            ...(recording === undefined ? {} : { actionID: recording.actionID }),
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

async function readHeldInput(deps: ActDeps, ktx: KernelReadTx, actionID: ActionID, input: unknown) {
  const log = deps.context.log;

  const held = await readHeldSecret(log, ktx, actionID);

  if (held === undefined) {
    return { kind: 'present', value: input } as const;
  }

  const read = await log.readPayload(ktx.tx, held.eventID);

  const fields =
    read.kind === 'present'
      ? parseOrNull(() => parseActionPayload(ACTION_SECRET_HELD, read.payload))
      : null;

  return fields === null || !isRecord(input)
    ? ({ kind: 'unreadable', detail: 'the held secret input could not be opened' } as const)
    : ({ kind: 'present', value: { ...input, ...fields } } as const);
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

  const judged = await judgeAction(deps, ktx, ktx.wired, {
    installed,
    asker: view,
    presence: null,
    value: parsed.value,
    inputDigest: buildInputDigest(installed, parsed.plain, deps.env.fingerprint),
    check: request.check,
    intent: request.intent,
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
