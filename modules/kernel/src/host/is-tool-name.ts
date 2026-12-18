const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/u;

// Whether every model provider takes the name for a tool.
export function isToolName(name: string): boolean {
  return TOOL_NAME.test(name);
}
