import type { MemorySourceRef } from '../types';

// What a version cites, in words that name each event's kind and its ID. A forgotten event shows
// its ID alone, since nothing of it is left to name.
export function renderMemorySources(
  sources: readonly MemorySourceRef[],
  ownerName: string,
): string | null {
  return sources.length === 0
    ? null
    : `cites ${sources.map((source) => describeSource(source, ownerName)).join(', ')}`;
}

function describeSource(source: MemorySourceRef, ownerName: string): string {
  const id = `#${String(source.eventID)}`;

  if (source.isForgotten) {
    return `${id}, since forgotten`;
  }

  const inTask = source.task === null ? '' : ` in task ${source.task}`;

  if (source.kind === 'owner_message') {
    return `${ownerName}'s message ${id}${inTask}`;
  }

  if (source.kind === 'assistant_message') {
    return `your reply ${id}${inTask}`;
  }

  if (source.kind === 'task_message') {
    return `a task message ${id}${inTask}`;
  }

  return `a ${source.tool ?? 'tool'} result ${id}${inTask}`;
}
