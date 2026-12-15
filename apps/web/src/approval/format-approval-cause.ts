interface CauseFacts {
  readonly proposal: { readonly cause: string };
}

const causes: Readonly<Record<string, string>> = {
  direct_request: 'You requested this action, and your rules require approval.',
  repeat: 'You already answered a request for this action.',
  outside_steering: 'Your rules don’t cover this destination.',
  always_ask: 'You always review this kind of action.',
  ask_rule: 'Your rules require approval for this action.',
  no_rule: 'Your rules don’t cover this action here.',
  condition_error: 'Nixie couldn’t check a condition in your rules.',
  skill_write: 'nixie wants to change one of its skills.',
  proposed_rule: 'You approved this kind of action 3 times. You can now save a rule for it.',
  mandate: 'Nixie can act on its own until the mandate ends.',
  mcp_config: 'Your settings add an MCP server or expand its permissions.',
  mcp_allow: 'An MCP server changed the inputs a tool accepts.',
  rule_widening: 'This change allows more actions under an existing rule.',
  task_rules: 'Without these rules, nixie would ask each time the job runs.',
};

// The plain words for why a proposal waits. A cause this client does not know reads as a generic
// reason, because a newer release can add one.
export function formatApprovalCause(item: CauseFacts): string {
  return causes[item.proposal.cause] ?? 'Nixie needs your approval.';
}
