type MemoryOrigin = 'owner' | 'conversation' | 'task' | 'lapse';

type MemorySource = 'owner' | 'owner_data' | 'untrusted';

const origins: Readonly<Record<MemoryOrigin, string>> = {
  owner: 'you wrote it',
  conversation: 'by the conversation',
  task: 'by a task',
  lapse: 'by its end time',
};

const sources: Readonly<Record<MemorySource, string>> = {
  owner: 'your own words',
  owner_data: 'your data',
  untrusted: 'outside content',
};

export function formatMemoryProvenance(origin: MemoryOrigin, source: MemorySource): string {
  return `${origins[origin]}, from ${sources[source]}`;
}
