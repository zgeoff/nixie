import { pick } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionID, ChoiceSpec, JudgedImpact, Ruling } from '../types.ts';
import { drawDescription } from './draw-description.ts';
import { readRunRejection } from './read-run-rejection.ts';
import type { ActDeps, CardContacts } from './types.ts';
import { writeDescribed } from './write-described.ts';
import { writeSettled, writeSettledAs } from './write-settled.ts';
import type { SettledResult } from './write-settled.ts';

export interface RulingOutcome {
  readonly actionID: ActionID;
  readonly installed: InstalledOperation;
  readonly value: unknown;
  readonly ruling: Exclude<Ruling, { kind: 'allow' }>;
  readonly impact: JudgedImpact;
  readonly cardContacts: CardContacts;

  // The stretch of work that asks, or null for work with no end.
  readonly run: SubjectRef | null;

  // What the work may ask for, which a question keeps for the action that its answer runs.
  readonly reach: readonly string[];
  readonly inputDigest: string;
}

// A deny settles the action now. An ask raises a question that holds the action until someone
// answers it, it expires, or its cause stops. An operation with secret input fails instead, and a
// call the user already rejected in this stretch of work is rejected again with no question.
export function writeRulingOutcome(
  deps: ActDeps,
  ktx: KernelWriteTx,
  outcome: RulingOutcome,
): Promise<SettledResult> {
  return match(outcome.ruling)
    .with({ kind: 'deny' }, (ruling) =>
      writeSettled(
        ktx,
        outcome.actionID,
        {
          kind: 'denied',
          actionID: outcome.actionID,
          reason: ruling.reason,
          ...pick(ruling, ['canRetry']),
        },
        [],
      ),
    )
    .with({ kind: 'ask' }, (ruling) =>
      hasSecretInput(outcome.installed)
        ? writeSettled(
            ktx,
            outcome.actionID,
            {
              kind: 'failed',
              actionID: outcome.actionID,
              reason: buildHoldRefusal(outcome.installed),
            },
            [],
          )
        : writeQuestion(deps, ktx, outcome, ruling),
    )
    .exhaustive();
}

// The log keeps only a digest of a secret input field, so an answer could not run the action with
// the value it was asked with.
function hasSecretInput(installed: InstalledOperation): boolean {
  return (installed.operation.secret?.input?.length ?? 0) > 0;
}

function buildHoldRefusal(installed: InstalledOperation): string {
  return `${installed.name} takes secret input that nixie does not keep, so it cannot wait for an answer`;
}

async function writeQuestion(
  deps: ActDeps,
  ktx: KernelWriteTx,
  outcome: RulingOutcome,
  ruling: Extract<Ruling, { kind: 'ask' }>,
): Promise<SettledResult> {
  const earlier =
    outcome.run === null
      ? null
      : await readRunRejection(ktx, {
          run: outcome.run,
          operation: outcome.installed.name,
          inputDigest: outcome.inputDigest,
        });

  if (earlier !== null) {
    return writeSettled(
      ktx,
      outcome.actionID,
      {
        kind: 'rejected',
        actionID: outcome.actionID,
        byActorID: earlier.byActorID,
        earlierShortID: earlier.shortID,
      },
      [],
    );
  }

  const uses = outcome.impact.uses ?? [];

  if (outcome.impact.replacesOlder === true && uses.length > 0) {
    await withdrawReplaced(deps, ktx, outcome.actionID, uses);
  }

  const drawn = await drawDescription(deps, ktx.tx, outcome);

  // Nothing has run, so no output says whether the result is private; an operation that may keep
  // it private keeps these words private too.
  await writeDescribed(ktx, {
    actionID: outcome.actionID,
    installed: outcome.installed,
    description: drawn.description,
    reads: drawn.reads,
    isPrivate: outcome.installed.operation.isPrivate !== undefined,
    changesData: false,
    touched: uses,
  });

  const question = await deps.parts().questions.raise(ktx, {
    actionID: outcome.actionID,
    reason: { kind: 'ruling', reason: ruling.reason, sendID: null },
    choices: pickAskChoices(drawn.description),
    description: drawn.description,
    expiry: { operationAtMs: drawn.expiresAtMs, policyAtMs: ruling.expiresAtMs ?? null },
    uses,
  });

  // What the card shows came from what its drawing read, so those subjects are its sources.
  return writeSettledAs(ktx, {
    actionID: outcome.actionID,
    result: {
      kind: 'asked',
      actionID: outcome.actionID,
      questionID: question.questionID,
      shortID: question.shortID,
      reason: ruling.reason,
    },
    reads: [],
    stored: { kind: 'whole' },
    sources: drawn.reads,
    reach: outcome.reach,
  });
}

// A newer proposal closes the older card of the same actor, in work of the same cause, about any
// subject it uses.
async function withdrawReplaced(
  deps: ActDeps,
  ktx: KernelWriteTx,
  actionID: ActionID,
  uses: readonly SubjectRef[],
): Promise<void> {
  const view = await deps.parts().actions.readAction(ktx, actionID);

  invariant(view !== null, 'an action asks only after its start is written');

  for (const subject of uses) {
    await deps
      .parts()
      .questions.withdrawUsing(ktx, subject, { actorID: view.actor.id, cause: view.cause });
  }
}

// A description that failed to draw offers only the choice that changes nothing.
function pickAskChoices(
  description: Awaited<ReturnType<typeof drawDescription>>['description'],
): readonly ChoiceSpec<string>[] {
  const reject: ChoiceSpec<string> = { choice: 'reject', label: 'Reject' };

  if (description.kind === 'failed') {
    return [reject];
  }

  const takesEdits = description.value.fields.some(
    (field) => 'edit' in field && field.edit !== undefined,
  );

  return [
    { choice: 'approve', label: 'Approve', ...(takesEdits ? { takesEdits } : {}) },
    reject,
    { choice: 'later', label: 'Ask me later' },
  ];
}
