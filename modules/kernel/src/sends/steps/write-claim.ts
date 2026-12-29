import { toTagged } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { buildActionOrigin } from '../../act/build-action-origin.ts';
import { parseOrNull } from '../../act/parse-or-null.ts';
import type { WaitMarks } from '../../act/types.ts';
import type { JsonObject } from '../../core-tier/types.ts';
import { readHoldFacts } from '../../holds/read-holds.ts';
import { readSendHolds } from '../../holds/read-send-holds.ts';
import type { InstalledOperation, KernelWriteTx } from '../../kernel-parts.ts';
import type {
  ActionID,
  ActionOrigin,
  AnyOperation,
  Destination,
  JudgedImpact,
  Ruling,
  SendID,
  SendTimes,
} from '../../types.ts';
import { buildSendKey } from '../build-send-key.ts';
import { tooLateReason } from '../constants.ts';
import { collectNewPlaces } from '../decide/collect-new-places.ts';
import { isOwnerRetry } from '../decide/is-owner-retry.ts';
import { pickAttemptCheckStep } from '../decide/pick-attempt-check-step.ts';
import { pickClaimBar } from '../decide/pick-claim-bar.ts';
import { pickRetryRule } from '../decide/pick-retry-rule.ts';
import { isSendAway } from '../is-send-away.ts';
import { parseRetryRule } from '../parse-retry-rule.ts';
import { parseSendPayload } from '../parse-send-payload.ts';
import { resolveStartBefore } from '../resolve-start-before.ts';
import { resolveTries } from '../resolve-tries.ts';
import type { SendsDeps } from '../types.ts';
import { readSendApproval } from './read-send-approval.ts';
import { readSendIntent } from './read-send-intent.ts';
import { readSendRow } from './read-send-row.ts';
import { readStanding } from './read-standing.ts';
import { writeOperationGone } from './write-operation-gone.ts';
import { writeSendHeld } from './write-send-held.ts';
import { writeSendOutcome } from './write-send-outcome.ts';
import { writeStuck } from './write-stuck.ts';
import { writeUnresolved } from './write-unresolved.ts';

export interface ClaimedAttempt {
  readonly actionID: ActionID;
  readonly sendID: SendID;
  readonly feature: string;

  // The operation as the attempt began, which records the answer even if it has gone since.
  readonly installed: InstalledOperation;
  readonly send: NonNullable<AnyOperation['send']>;

  // Whom the rules let it reach, and where they let its requests go.
  readonly destinations: readonly Destination[];
  readonly contacts: JudgedImpact['contacts'];
  readonly intent: unknown;
  readonly origin: ActionOrigin;
  readonly key: string;
  readonly attempt: number;

  // How many attempts it gets in all.
  readonly tries: number;
  readonly times: SendTimes;
  readonly given: JsonObject | null;
}

// Marks the attempt started once the policy allows it. Gives unchecked when nothing asked the policy,
// and null for a send that ended or waits on the owner. Throws, which leaves the send queued as it
// was, when the policy or the send's own code could not say how it goes on.
export async function writeClaim(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  marks: WaitMarks,
  sendID: string,
): Promise<ClaimedAttempt | 'unchecked' | null> {
  const row = await readSendRow(ktx, sendID);

  if (row?.state !== 'queued' || row.next_attempt_at_ms === null) {
    return null;
  }

  if (row.next_attempt_at_ms > ktx.nowMs) {
    return 'unchecked';
  }

  // Read where the attempt is marked as started, so a hold that commits first always wins.
  const facts = await readHoldFacts(ktx);

  const installed = deps.context.operations.get(row.operation);
  const send = installed?.operation.send;

  const holds = await readSendHolds(ktx, deps.context, facts, {
    row,
    runsWhileHeld: send?.runsWhileHeld === true,
  });

  if (holds.length > 0 || isSendAway(deps.context.operations, row)) {
    return 'unchecked';
  }

  // Nothing of a gone operation can run.
  if (installed === undefined || send === undefined) {
    await writeOperationGone(ktx, deps, row.send_id);

    return null;
  }

  const intent = await readSendIntent(ktx.tx, deps.context.log, row, send);

  if (intent.kind === 'erased' && row.may_have_gone === 0) {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'forget' });

    return null;
  }

  if (intent.kind !== 'present') {
    await writeStuck(ktx, deps, row, {
      why: 'what to send can no longer be read',
      reason: 'intent-missing',
    });

    return null;
  }

  // The clock is read anew at each look, because the rules can take seconds.
  const isTooLate = (): boolean => {
    const startBeforeMs = resolveStartBefore(send, intent.value, row);

    return startBeforeMs !== null && deps.context.clock.now() > startBeforeMs;
  };

  const writeEndedLate = (): Promise<void> =>
    writeSendOutcome(ktx, deps, row, { kind: 'failed', reason: tooLateReason, tooLate: true });

  if (isTooLate()) {
    await writeEndedLate();

    return null;
  }

  const tries = resolveTries(send, intent.value);
  const isOwnerChoice = isOwnerRetry(row);

  // The window of a key can close while the rules are read too.
  const readBar = (): ReturnType<typeof pickClaimBar> =>
    pickClaimBar({
      retry: pickRetryRule(parseRetryRule(row), send.retry),
      mayHaveGone: row.may_have_gone === 1,
      isOwnerRetry: isOwnerChoice,
      isAnswered: row.asked_midway_at_ms !== null,
      isRestored: row.is_restored === 1,
      keyFirstAttemptAtMs: row.key_first_attempt_at_ms,
      nowMs: deps.context.clock.now(),
    });

  const barBefore = readBar();

  if (barBefore !== null) {
    await writeUnresolved(ktx, deps, row, { reason: barBefore });

    return null;
  }

  const standing = await readStanding(ktx, deps, row);

  // "Send it again" lets one attempt go past a stop that came before it.
  if (isOwnerChoice ? standing.isStoppedSinceRetry : standing.isStopped) {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'stop' });

    return null;
  }

  const actionID = toTagged<ActionID>(row.action_id);
  const attempt = row.attempts + 1;

  const runCheck = (answeredSeq: number | null) =>
    deps.parts().actions.checkPolicy(ktx, {
      actionID,
      marks,
      intent: intent.value,
      check: { kind: 'attempt', sendID: toTagged<SendID>(sendID), attempt, answeredSeq },
    });

  const approval = await readSendApproval(ktx, deps, row);

  const approved = approval.contacts;

  const covered = await runCheck(approval.answeredSeq);

  const newPlaces = match(covered)
    .with({ kind: 'ruled' }, (ruled) =>
      approved === null ? [] : collectNewPlaces(ruled.contacts, approved),
    )
    .with({ kind: 'unusable-input' }, { kind: 'bad-place' }, () => [])
    .exhaustive();

  // The approval says nothing of a new place, so a rule that already denied it still does.
  const checked = newPlaces.length === 0 ? covered : await runCheck(null);

  if (checked.kind === 'unusable-input') {
    await writeStuck(ktx, deps, row, { why: checked.reason, reason: 'intent-missing' });

    return null;
  }

  if (checked.kind === 'bad-place') {
    await (row.may_have_gone === 1
      ? writeUnresolved(ktx, deps, row, { reason: 'refused', words: checked.reason })
      : writeSendOutcome(ktx, deps, row, { kind: 'failed', reason: checked.reason }));

    return null;
  }

  const ruling = checked.ruling;

  const step = pickAttemptCheckStep(ruling.kind, {
    askedAtMs: row.asked_at_ms,
    approvedAtMs: row.answered_at_ms,
    hasNewPlace: newPlaces.length > 0,
  });

  if (step.kind === 'abandon') {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'ruling' });

    return null;
  }

  if (step.kind === 'ask') {
    await writeSendHeld(ktx, deps, row, {
      kind: 'ruling',
      attempt,
      reason: newPlaces.length === 0 ? ruling.reason : buildNewPlaceReason(newPlaces),
      expiresAtMs: ruling.kind === 'ask' ? (ruling.expiresAtMs ?? null) : null,
    });

    return null;
  }

  const action = await deps.parts().actions.readAction(ktx, actionID);

  invariant(action !== null, 'a send belongs to a recorded action');

  const given = await readGiven(ktx, deps, row.given_event_id);

  // Judged last, by the clock, so nothing is read between these looks and the start.
  if (isTooLate()) {
    await writeEndedLate();

    return null;
  }

  const barSince = readBar();

  if (barSince !== null) {
    await writeUnresolved(ktx, deps, row, { reason: barSince });

    return null;
  }

  const key = buildSendKey(row);

  await ktx.append({
    kind: 'kernel.send-attempt-started',
    subject: { type: 'kernel.send', id: sendID },
    clear: { attempt, key },
  });

  return {
    actionID,
    sendID: toTagged<SendID>(sendID),
    feature: installed.feature,
    installed,
    send,
    destinations: checked.destinations,
    contacts: checked.contacts,
    intent: intent.value,
    origin: buildActionOrigin(deps.context.operations, action),
    key,
    attempt,
    tries,
    times: {
      queuedAtMs: row.queued_at_ms,
      approvedAtMs: row.answered_at_ms,
      startedAtMs: ktx.nowMs,
    },
    given,
  };
}

function buildNewPlaceReason(places: readonly string[]): Ruling['reason'] {
  return {
    text: `it would now contact ${places.join(' and ')}, which the card you approved did not name`,
    credits: [],
  };
}

// What the user filled in when the attempt before asked, read back at each claim, after a restart
// too. The send keeps its answer when the action is forgotten.
async function readGiven(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  eventID: string | null,
): Promise<JsonObject | null> {
  if (eventID === null) {
    return null;
  }

  const read = await deps.context.log.readPayload(ktx.tx, eventID);

  if (read.kind !== 'present') {
    return null;
  }

  const payload = parseOrNull(() => parseSendPayload('kernel.send-answered', read.payload));

  return payload?.given ?? null;
}
