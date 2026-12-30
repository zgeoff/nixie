const NAMES: Readonly<Record<string, string>> = {
  session: 'The conversation',
  task: 'Tasks',
  compaction: 'Summaries',
  call: 'Calls',
  shared: 'Shared guidance',
};

// What a prompt is for, in your words. One that another package brings shows by its own name.
export function formatPromptName(prompt: string): string {
  return Object.hasOwn(NAMES, prompt) ? (NAMES[prompt] ?? prompt) : prompt;
}
