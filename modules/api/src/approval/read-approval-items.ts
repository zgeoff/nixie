import type { TapHeldAction, UnknownOutcome } from '@heynixie/actions';
import { probeRetryRefused, readTapHeldActions, readUnknownOutcomes } from '@heynixie/actions';
import { readMessageTimeZone } from '@heynixie/connectors/time';
import { buildActionProposalSentence } from '@heynixie/policy/action';
import type { ProposalCoreDeps } from '@heynixie/proposals';
import {
  pickPasskeyChoices,
  pickProposalChoices,
  readActionFreshTap,
  readFreshTap,
  readLeftProposalIDs,
  readOpenProposals,
} from '@heynixie/proposals';
import type { APIContext, ReadViewMemory } from '../types';
import { defaultApprovalSettings } from '../utils/default-api-settings';
import { collectOrderedRows, pickApprovalGroup } from './collect-ordered-rows';
import { readApprovalBodies } from './read-approval-bodies';
import { readApprovalChains } from './read-approval-chains';
import { toApprovalRow } from './to-approval-row';

// The open rows that have a handler and a body, in the digest's order.
export async function readApprovalItems(
  context: APIContext,
  deps: ProposalCoreDeps,
  readMemory: ReadViewMemory,
) {
  const db = context.log.writer.db;
  const approvals = context.settings.approvals ?? defaultApprovalSettings;

  const rows = await readOpenProposals(db, context.clock.now());
  const bodies = await readApprovalBodies(deps, readMemory, rows);

  const directory = new Map(context.settings.taskDirectory.map((task) => [task.taskID, task.name]));

  const proposers = [...new Set(rows.flatMap((row) => row.taskID ?? row.thread ?? []))];

  const leftByProposer = new Map<string, ReadonlySet<string>>();

  for (const proposer of proposers) {
    const left = await readLeftProposalIDs(db, [proposer]);

    leftByProposer.set(proposer, left);
  }

  const items = rows.flatMap((row) => {
    const body = bodies.get(row.id);

    if (body === undefined || body === null) {
      return [];
    }

    const proposer = row.taskID ?? row.thread;

    // A card that stays open after its first proposer took its stake back names no one task
    const taskID =
      proposer !== null && leftByProposer.get(proposer)?.has(row.id) === true ? null : proposer;

    return [
      {
        proposal: row,
        group: pickApprovalGroup(row),
        taskName: taskID === null ? null : (directory.get(taskID) ?? taskID),
        taskID,
        body,
      },
    ];
  });

  const chains = await readApprovalChains(
    context,
    items.flatMap((item) =>
      item.taskID === null
        ? []
        : [
            {
              proposalID: item.proposal.id,
              taskID: item.taskID,
              createdSequence: item.proposal.createdSequence,
            },
          ],
    ),
  );

  const messageZone = await readMessageTimeZone(context.log);
  const unknown = await readUnknownOutcomes(context.log);
  const lockedHolds = await readTapHeldActions(context.log);

  const ordered = collectOrderedRows(items);

  const freshTaps = new Map<string, boolean>();

  for (const item of ordered) {
    freshTaps.set(item.proposal.id, (await readFreshTap(db, item.proposal)) !== null);
  }

  const unknownTaps = new Map<string, boolean>();

  for (const outcome of unknown) {
    const tap = await readActionFreshTap(db, outcome.actionID);

    unknownTaps.set(outcome.actionID, tap !== null);
  }

  const refusedRetries = await readRefusedRetries(context, unknown);

  return {
    defer: {
      defaultMinutes: approvals.defaultMinutes,
      eveningAt: approvals.eveningAt,
      morningAt: approvals.morningAt,
      zone: messageZone ?? approvals.defaultZone,
    },
    items: ordered.map((item) => ({
      group: item.group,
      proposal: toApprovalRow(item.proposal),
      body: item.body,
      task: item.taskID === null ? null : { id: item.taskID, name: item.taskName ?? item.taskID },
      chain: item.taskID === null ? [] : (chains.get(item.proposal.id) ?? []),
      choices: pickProposalChoices(item.proposal).filter(
        (choice) => freshTaps.get(item.proposal.id) !== true || choice !== 'always_allow',
      ),
      passkeyChoices: [...pickPasskeyChoices(item.proposal)],
      isFreshTap: freshTaps.get(item.proposal.id) === true,
    })),
    unknownOutcomes: unknown.map((outcome) =>
      buildUnknownItem(outcome, directory, {
        isFreshTap: unknownTaps.get(outcome.actionID) === true,
        isRetryRefused: refusedRetries.has(outcome.actionID),
      }),
    ),
    lockedHolds: lockedHolds.map((held) => buildLockedHoldItem(held, directory)),
  };
}

// The unknown outcomes whose retry a feature's settler refuses
async function readRefusedRetries(
  context: APIContext,
  unknown: readonly UnknownOutcome[],
): Promise<ReadonlySet<string>> {
  const refused = new Set<string>();

  for (const outcome of unknown) {
    const isRefused = await probeRetryRefused(context.log, context.log.writer.db, outcome.actionID);

    if (isRefused) {
      refused.add(outcome.actionID);
    }
  }

  return refused;
}

interface UnknownItemFacts {
  readonly isFreshTap: boolean;

  // true when a settler of a feature refuses a retry, because the action may already have gone through
  readonly isRetryRefused: boolean;
}

// The unknown outcomes list first, because an action that may have happened is the one thing the
// owner cannot leave to the digest's order.
function buildUnknownItem(
  outcome: UnknownOutcome,
  directory: ReadonlyMap<string, string>,
  facts: UnknownItemFacts,
) {
  const choices = pickUnknownChoices(outcome, facts.isRetryRefused);

  return {
    group: 'unknown_outcome' as const,
    action: {
      actionID: outcome.actionID,
      tool: outcome.tool,
      sentence: buildActionProposalSentence(outcome.tool, outcome.effects, outcome.destinations),
      fields: { ...outcome.fields },
      riskClass: outcome.riskClass,
      reason: outcome.ownerReason,
      becameUnknownAt: new Date(outcome.becameUnknownAt),
      attempts: outcome.attempts.map((attempt) => ({
        attempt: attempt.attempt,
        at: new Date(attempt.at),
      })),
      checks: outcome.checks.map((check) => ({ answer: check.answer, at: new Date(check.at) })),
    },
    task: { id: outcome.taskID, name: directory.get(outcome.taskID) ?? outcome.taskID },
    choices,
    passkeyChoices:
      outcome.riskClass === 'routine' || !choices.includes('retry') ? [] : ['retry' as const],
    isFreshTap: facts.isFreshTap,
  };
}

// An action that spends offers "didn't happen", which gives its charge back. A retry that a settler
// refuses is not offered.
function pickUnknownChoices(outcome: UnknownOutcome, isRetryRefused: boolean) {
  return [
    'happened' as const,
    ...(outcome.effects.includes('spend') ? ['didnt_happen' as const] : []),
    ...(isRetryRefused ? [] : ['retry' as const]),
    'drop' as const,
  ];
}

// An approved action that waits for its owner's fresh tap, which the digest lists beside the
// unknown outcomes because the owner alone can release it.
function buildLockedHoldItem(held: TapHeldAction, directory: ReadonlyMap<string, string>) {
  return {
    group: 'locked_tap' as const,
    action: {
      actionID: held.actionID,
      tool: held.tool,
      sentence: buildActionProposalSentence(held.tool, held.effects, held.destinations),
      fields: { ...held.fields },
    },
    task: { id: held.taskID, name: directory.get(held.taskID) ?? held.taskID },
  };
}
