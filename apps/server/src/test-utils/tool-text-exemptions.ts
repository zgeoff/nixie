import type { ToolTextRule } from './collect-tool-text-failures';

// The places where a tool's text holds a word that a rule matches, one entry for each tool, rule and
// path. Each is a tool whose job is money, such as the wallet tools, a field that sets a limit, an
// example value, or a tool whose subject is review. A new tool or field never joins the list for text that gives a cost as a reason.
export const toolTextExemptions: readonly {
  readonly tool: string;
  readonly rule: ToolTextRule;
  readonly path: string;
}[] = [
  { tool: 'wallet.read', rule: 'cost-word', path: 'description' },
  { tool: 'task.start', rule: 'cost-word', path: 'input.limits.description' },
  { tool: 'task.start', rule: 'cost-word', path: 'input.limits.dollars.description' },
  { tool: 'rule.propose_mandate', rule: 'cost-word', path: 'input.rules.lift.description' },
  { tool: 'rule.propose_mandate', rule: 'cost-word', path: 'input.rules.lift.budget.description' },
  {
    tool: 'rule.propose_mandate',
    rule: 'cost-word',
    path: 'input.rules.lift.perAction.description',
  },
  { tool: 'moment.keep', rule: 'cost-word', path: 'input.title.description' },
  { tool: 'moment.find', rule: 'cost-word', path: 'input.query.description' },
  { tool: 'proposal.list_pending', rule: 'review-wait', path: 'description' },
  { tool: 'mcp.list_servers', rule: 'review-wait', path: 'description' },
  { tool: 'rule.propose_mandate', rule: 'review-wait', path: 'description' },
];
