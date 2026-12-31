// What the assistant can do with a script, by the operation that does it, each as a phrase
// that follows "You can". No feature may name another, so the distribution puts them together.
export const ABILITIES = {
  'memory.remember': 'keep lasting preferences',
  'notebook.edit': 'revise your notes',
  'threads.read': 'search earlier conversations',
  'threads.wait': 'set a trigger for later',
} as const satisfies Readonly<Record<string, string>>;
