// Result expiry starts at an action and can cross any subject whose events quote another result.
// Keep this list in step with the features that write quotes.
export const RESULT_QUOTE_TYPES: ReadonlySet<string> = new Set([
  'kernel.action',
  'threads.message',
  'scripts.outcome',
  'scripts.script',
  'calls.call',
  'agent.thread',
]);

// Stands under the conversation's prompt while the idle clock is on, so the model knows why a bare
// time reaches it.
export const IDLE_WAKE_SENTENCE = 'The clock occasionally wakes you when nothing else has.';

// The operations that the model has from the start of a transcript, as tools and as functions of a
// script. It finds the rest with a search, or with a script's help.
export const STARTS_LOADED = [
  'calls.goodbye',
  'memory.edit',
  'memory.recall',
  'memory.remember',
  'notebook.edit',
  'notebook.find',
  'notebook.read',
  'notebook.write',
  'reminders.list',
  'reminders.set',
  'skills.read',
  'tasks.list',
  'tasks.message',
  'tasks.send',
  'threads.read',
  'time.now',
  'web.fetch',
  'web.search',
] as const;

// What the description of execute shows a thread that can find notes.
export const SCRIPT_EXAMPLE = {
  operation: 'notebook.find',
  code: "const found = await nixie.notebook.find({ query: 'garden' }); return found.notes.map((note) => note.title);",
} as const;
