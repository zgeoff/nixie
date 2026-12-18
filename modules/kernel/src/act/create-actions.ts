import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildFeatureReadTx } from '../host/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../host/build-feature-write-tx.ts';
import { buildTxScope } from '../host/build-tx-scope.ts';
import type { Actions, KernelReadTx, KernelWriteTx, PolicyCheckRequest } from '../kernel-parts.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { ActionID, Question, Ruling } from '../types.ts';
import { buildInputDigest } from './build-input-digest.ts';
import { drawDescription } from './draw-description.ts';
import { judgeAction } from './judge-action.ts';
import { parseActInput } from './parse-act-input.ts';
import { readActionResult } from './read-action-result.ts';
import { readActionView } from './read-action-view.ts';
import { readEdits } from './read-edits.ts';
import { readOnceReplay } from './read-once-replay.ts';
import type { OnceKey } from './read-once-replay.ts';
import { resumeAction } from './resume-action.ts';
import { runAct } from './run-act.ts';
import { runCheck } from './run-check.ts';
import type { ActDeps, ActRequest } from './types.ts';
import { writeForget } from './write-forget.ts';
import { writeRuled } from './write-ruled.ts';
import { writeSettled } from './write-settled.ts';

export interface KernelActions extends Actions {
  readonly act: (request: ActRequest) => ReturnType<typeof runAct>;

  // What the call under the key became, without acting.
  readonly findAction: (key: OnceKey) => ReturnType<typeof readOnceReplay>;
}

export function createActions(deps: ActDeps): KernelActions {
  return {
    act: (request) => runAct(deps, request),
    findAction: (key) => deps.context.read((ktx) => readOnceReplay(deps, ktx, key, null)),
    resume: (request) => resumeAction(deps, request),
    redraw: async (ktx, actionID, input) => {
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

      const drawn = await drawDescription(deps, ktx.tx, installed, parsed.value);

      return drawn.description;
    },
    readRaised: async (ktx, eventID) => {
      const read = await deps.context.log.readPayload(ktx.tx, eventID);

      const text = read.kind === 'present' ? read.payload['descriptionJSON'] : undefined;

      return typeof text === 'string' ? QUESTION_SCHEMAS.description.parse(JSON.parse(text)) : null;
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
        return { kind: 'gone', detail: `${view.operation} has gone` };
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
        actor: view.actor,
        cause: view.cause,
        value: parsed.value,
      });

      return checked === null || checked.kind === 'invalid' ? checked : { ...checked, actionID };
    },
    readEdits: (ktx, actionID) => readEdits(deps, ktx, actionID),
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

const KEPT_FIELD = z.object({ label: z.string(), value: z.string() });
const KEPT_WORDS = z.object({ sentence: z.string(), fields: z.array(KEPT_FIELD) });

// The words an action was described with as it began, for one whose operation has gone since.
async function readKeptWords(
  deps: ActDeps,
  ktx: KernelReadTx,
  actionID: ActionID,
): Promise<Question['description']> {
  const row = await ktx.db
    .selectFrom('kernel_actions')
    .select('described_event_id')
    .where('action_id', '=', actionID)
    .executeTakeFirst();

  const eventID = row?.described_event_id ?? null;
  const read = eventID === null ? null : await deps.context.log.readPayload(ktx.tx, eventID);
  const words = read?.kind === 'present' ? KEPT_WORDS.safeParse(read.payload).data : undefined;

  return words === undefined
    ? { kind: 'failed' }
    : { kind: 'drawn', value: words, version: `kept/${eventID ?? ''}` };
}

// Asks the policy again for an action already recorded, such as before a send's next attempt. An
// input since forgotten, a failed impact or a stop all deny, and every ruling is recorded.
async function checkPolicy(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: PolicyCheckRequest,
): Promise<Ruling> {
  const ruling = await readCheckRuling(deps, ktx, request);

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
    ruling,
    routine: false,
  });

  return ruling;
}

async function readCheckRuling(
  deps: ActDeps,
  ktx: KernelWriteTx,
  request: PolicyCheckRequest,
): Promise<Ruling> {
  const view = await readActionView(deps, ktx, request.actionID);

  const installed = view === null ? undefined : deps.context.operations.get(view.operation);

  if (view === null || installed === undefined || view.input.kind !== 'present') {
    return buildDenial('the action or its input is gone');
  }

  const parsed = parseActInput(installed.operation, view.input.value);

  if (parsed.kind === 'invalid') {
    return buildDenial('the stored input no longer parses');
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
    ...(request.destination === undefined ? {} : { destination: request.destination }),
  });

  if (judged.kind === 'stopped') {
    return buildDenial('the host stopped');
  }

  if (judged.kind === 'failed') {
    return buildDenial(judged.reason);
  }

  return judged.ruling;
}

function buildDenial(text: string): Ruling {
  return { kind: 'deny', reason: { text, credits: [] } };
}
