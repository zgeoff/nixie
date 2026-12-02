// The tools that every session holds in full. The model sees any other tool by its name until it
// loads the tool with a search, so a tool that most turns need belongs here.
const loadedToolNames: ReadonlySet<string> = new Set([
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

export function isToolDeferred(name: string): boolean {
  return !loadedToolNames.has(name);
}
