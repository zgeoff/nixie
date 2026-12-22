import type { V1RuleConversion } from './types.ts';

// The conversion window's session and report, in the shape the import's extension contract gives
// them, so a feature importer can pass its own session through.
export interface RuleConversionSession {
  readonly act: (
    role: 'owner' | 'assistant',
    operation: string,
    input: unknown,
  ) => Promise<
    | { readonly kind: 'done'; readonly value: unknown }
    | { readonly kind: 'asked'; readonly questionShortID: string }
    | { readonly kind: 'refused' | 'denied' | 'invalid'; readonly detail: string }
  >;
}

interface RuleConversionItem {
  readonly what: string;
  readonly detail: string;
}

export interface RuleConversionReport {
  readonly applied: readonly RuleConversionItem[];
  readonly pending: readonly RuleConversionItem[];
  readonly unrepresentable: readonly RuleConversionItem[];
  readonly refusals?: readonly { readonly code: string; readonly detail: string }[];
}

const PENDING_LAPSE =
  'The question lapses unanswered like any other, and the rule then stays unwritten; write it again in the app.';

// Acts each converted rule in the conversion's order. An ask or a deny only narrows, so the owner
// writes it; an allow widens access, so the assistant writes it and the real policy leaves it as a
// question for the owner. A rule that matches no v2 action is listed with the ones v2 can't hold.
export async function applyV1RuleConversion(
  conversion: V1RuleConversion,
  session: RuleConversionSession,
): Promise<RuleConversionReport> {
  if (conversion.refusals.length > 0) {
    return { applied: [], pending: [], unrepresentable: [], refusals: conversion.refusals };
  }

  const applied: RuleConversionItem[] = [];
  const pending: RuleConversionItem[] = [];

  const unrepresentable: RuleConversionItem[] = [
    ...conversion.unrepresentable.map((rule) => ({
      what: `v1 rule ${rule.v1RuleID}`,
      detail: `${rule.reason}. ${renderFollowUp(rule.v1RuleID)}`,
    })),
    ...conversion.matchesNothing.map((rule) => ({
      what: `v1 rule ${rule.v1RuleID}`,
      detail: `left out because it matches no v2 action: ${rule.reason}. ${renderFollowUp(rule.v1RuleID)}`,
    })),
  ];

  for (const change of conversion.changes) {
    const what = `v1 rule ${change.v1RuleID}`;
    const isAllow = change.input.kind === 'write' && change.input.body.ruling === 'allow';
    const role = isAllow ? 'assistant' : 'owner';

    const written = await session.act(role, 'rules.change', change.input);

    const result =
      written.kind === 'done' && change.exportInput !== undefined
        ? await session.act(role, 'rules.change', change.exportInput)
        : written;

    const detail = [...change.notes, ...change.attention].join('; ');

    if (result.kind === 'done') {
      applied.push({ what, detail });
    } else if (result.kind === 'asked') {
      pending.push({
        what,
        detail: `waits as the question ${result.questionShortID}${detail === '' ? '' : `; ${detail}`}. ${PENDING_LAPSE} ${renderFollowUp(change.v1RuleID)}`,
      });
    } else if (isAllow) {
      unrepresentable.push({
        what,
        detail: `v2's rules ${result.kind} it: ${result.detail}. ${renderFollowUp(change.v1RuleID)}`,
      });
    } else {
      return {
        applied,
        pending,
        unrepresentable,
        refusals: [
          {
            code: 'rule-not-applied',
            detail: `v2's rules ${result.kind} v1's rule ${change.v1RuleID} (${result.detail}), and leaving it out would let more through. Retire it in v1, or change it, stop v1, and import again.`,
          },
        ],
      };
    }
  }

  return { applied, pending, unrepresentable };
}

// Where the owner finds the original rule in the stopped v1 source, since the report holds no rule
// body.
function renderFollowUp(v1RuleID: string): string {
  return `Find it in the stopped v1 source's rules table by rule_id ${v1RuleID}, and its text in rule_versions by that row's rule_hash.`;
}
