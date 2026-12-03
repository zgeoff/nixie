import type { ToolTextRule } from './collect-tool-text-failures';

// The places where a tool's text breaks a rule today, one entry for each tool, rule and path. The
// list only shrinks: a new tool or field never joins it, and a place whose text now passes leaves it.
export const toolTextExemptions: readonly {
  readonly tool: string;
  readonly rule: ToolTextRule;
  readonly path: string;
}[] = [];
