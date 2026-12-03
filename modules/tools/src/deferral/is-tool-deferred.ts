import type { ToolRegistry } from '../types';

// The tools that every session holds in full. The model sees any other tool by its name until it
// loads the tool with a search, so a tool belongs here only when most turns need it, or the
// assistant must call it at once.
export const loadedToolNames: ReadonlySet<string> = new Set([
  'memory.recall',
  'memory.remember',
  'memory.edit',
  'notebook.read',
  'notebook.find',
  'notebook.write',
  'notebook.edit',
  'log.read',
  'skill.read',
  'time.now',
  'web.fetch',
  'web.search',
  'reminder.set',
  'reminder.list',
  'task.message',
  'task.list',
  'task.report',
  'turn.end_silently',
  'call.hang_up',
]);

// A tool that a connected MCP server exposes stays deferred, even under the name of a loaded tool.
export function isToolDeferred(name: string, registry: Pick<ToolRegistry, 'isOwnTool'>): boolean {
  return !loadedToolNames.has(name) || !registry.isOwnTool(name);
}
