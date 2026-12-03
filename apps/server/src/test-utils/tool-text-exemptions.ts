import type { ToolTextRule } from './collect-tool-text-failures';

// The places where a tool's text breaks a rule today, one entry for each tool, rule and path. The
// list only shrinks: a new tool or field never joins it, and a place whose text now passes leaves it.
export const toolTextExemptions: readonly {
  readonly tool: string;
  readonly rule: ToolTextRule;
  readonly path: string;
}[] = [
  { tool: 'mail.list', rule: 'field-description', path: 'input.limit' },
  { tool: 'mail.list', rule: 'field-description', path: 'input.text' },
  { tool: 'mail.list', rule: 'field-description', path: 'input.unread' },
  { tool: 'mail.reply', rule: 'field-description', path: 'input.text' },
  { tool: 'mail.save_attachment', rule: 'owner-word', path: 'description' },
  { tool: 'mail.send', rule: 'field-description', path: 'input.subject' },
  { tool: 'mail.send', rule: 'field-description', path: 'input.text' },
  { tool: 'mail.send', rule: 'field-description', path: 'input.to' },
  { tool: 'place.list', rule: 'field-description', path: 'input.kind' },
  { tool: 'place.list', rule: 'field-description', path: 'input.trust' },
  { tool: 'place.narrow', rule: 'field-description', path: 'input.trust' },
  { tool: 'place.propose', rule: 'field-description', path: 'input.places' },
  { tool: 'place.propose', rule: 'field-description', path: 'input.places.trust' },
  { tool: 'prompt.read', rule: 'owner-word', path: 'description' },
  { tool: 'prompt.write', rule: 'field-description', path: 'input.files.path' },
  { tool: 'prompt.write', rule: 'field-description', path: 'input.files.text' },
  { tool: 'prompt.write', rule: 'owner-word', path: 'description' },
  { tool: 'prompt.write', rule: 'owner-word', path: 'input.reason.description' },
  { tool: 'proposal.list_pending', rule: 'field-description', path: 'input.family' },
  { tool: 'proposal.list_pending', rule: 'owner-word', path: 'description' },
  { tool: 'proposal.withdraw', rule: 'owner-word', path: 'description' },
  { tool: 'rule.list', rule: 'owner-word', path: 'description' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.cel' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.checks' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.checks.op' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.checks.value' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.contexts' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.destinations' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.effects' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.note' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.outcome' },
  { tool: 'rule.propose_mandate', rule: 'field-description', path: 'input.rules.sources' },
  { tool: 'rule.propose_mandate', rule: 'owner-word', path: 'description' },
  { tool: 'skill.reload', rule: 'owner-word', path: 'description' },
  { tool: 'skill.vendor', rule: 'owner-word', path: 'description' },
  { tool: 'skill.write', rule: 'field-description', path: 'input.files.path' },
  { tool: 'skill.write', rule: 'field-description', path: 'input.files.text' },
  { tool: 'skill.write', rule: 'owner-word', path: 'description' },
];
