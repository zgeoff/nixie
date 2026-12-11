import type { MemorySourceRef } from '../types';

const shownSources = 3;

// What a version cites, in words that name each event's kind and its ID, up to a fixed count so a
// line's length and the pinned core's budget stay bounded. A forgotten event shows its ID alone,
// since nothing of it is left to name.
export function renderMemorySources(
  sources: readonly MemorySourceRef[],
  ownerName: string,
): string | null {
  if (sources.length === 0) {
    return null;
  }

  const named = sources.slice(0, shownSources).map((source) => describeSource(source, ownerName));
  const hidden = sources.length - named.length;

  return hidden === 0
    ? `cites ${named.join(', ')}`
    : `cites ${named.join(', ')} and ${String(hidden)} more`;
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
