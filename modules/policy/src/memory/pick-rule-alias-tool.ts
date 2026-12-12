// The tool whose rules also cover a tool's calls: a re-file of topics moves what an edit changes.
export function pickRuleAliasTool(tool: string): string | null {
  return tool === 'memory.retopic' ? 'memory.edit' : null;
}
