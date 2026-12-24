// v1's words under the conversation's prompt while the idle clock is on, so the model knows why a
// bare time reaches it.
export const IDLE_WAKE_SENTENCE = 'The clock occasionally wakes you when nothing else has.';

// The operations whose tools the model holds from the start of a transcript: those that v1 chose, and
// scripts, which v1 lacks. It finds the rest with a search.
export const STARTS_LOADED = [
  'memory.edit',
  'memory.recall',
  'memory.remember',
  'notebook.edit',
  'notebook.find',
  'notebook.read',
  'notebook.write',
  'reminders.list',
  'reminders.set',
  'scripts.run',
  'skills.read',
  'tasks.list',
  'tasks.message',
  'tasks.send',
  'threads.read',
  'time.now',
] as const;
