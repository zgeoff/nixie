import type { MemoryVersion } from '../types';

type MemorySource = MemoryVersion['sources'][number];

// What a cited event is, in words that name its kind and its ID. A forgotten event shows its ID
// alone, since nothing of it is left to name.
export function formatMemorySource(source: MemorySource): string {
  const id = `#${String(source.eventID)}`;

  if (source.isForgotten) {
    return `Cites ${id}, since forgotten`;
  }

  const inTask = source.task === null ? '' : ` in task ${source.task}`;

  if (source.kind === 'owner_message') {
    return `Cites your message ${id}${inTask}`;
  }

  if (source.kind === 'assistant_message') {
    return `Cites a reply of nixie ${id}${inTask}`;
  }

  if (source.kind === 'task_message') {
    return `Cites a task message ${id}${inTask}`;
  }

  return `Cites a ${source.tool ?? 'tool'} result ${id}${inTask}`;
}
