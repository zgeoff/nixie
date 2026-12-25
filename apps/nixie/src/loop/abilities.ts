// What the assistant and its tasks can do with a script, by the operation that does it, each as a phrase
// that follows "You can". No feature may name another, so the distribution puts them together.
export const ABILITIES = {
  'memory.remember': 'keep lasting preferences',
  'notebook.edit': 'revise your notes',
  'reminders.set': 'schedule reminders',
  'tasks.create': 'start tasks',
  'threads.read': 'search earlier conversations',
} as const satisfies Readonly<Record<string, string>>;
