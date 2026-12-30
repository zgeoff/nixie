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

export const IDLE_WAKE_SENTENCE =
  'A heartbeat gives you a turn of your own. You can use it however you like, including ending it silently.';

// The triggers that belong to a conversation. Each wakes every agent in it, whichever one set it.
export const CONVERSATION_TRIGGERS: readonly string[] = ['conversation.quiet'];

// The operations that the model has from the start of a transcript, as tools and as functions of a
// script. It finds the rest with a search, or with a script's help.
export const STARTS_LOADED = [
  'calls.goodbye',
  'conversation.find',
  'conversation.list',
  'conversation.post-thread',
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
