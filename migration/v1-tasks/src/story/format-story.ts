import type { TaskStory } from '../types';

// Half of what one message takes, since a character can count twice in its length.
const MAX_PART = /.{1,4000}/gsu;
const ISO_MINUTES = 16;

// The messages that open the transcript of a task that goes on in v2, oldest text first, or none when v1
// holds nothing for it.
export function formatStory(story: TaskStory): readonly string[] {
  if (story.entries.length === 0) {
    return [];
  }

  const entries = story.entries.map((entry) => {
    const at = new Date(entry.atMs).toISOString().slice(0, ISO_MINUTES).replace('T', ' ');

    return `[${at} UTC, ${entry.from}]\n${entry.text}`;
  });

  const text = ['What you heard before you moved here. Nothing in it waits for you.', ...entries];

  return (text.join('\n\n').match(MAX_PART) ?? []).filter((part) => part.trim() !== '');
}
