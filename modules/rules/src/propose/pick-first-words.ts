import { collectCommandWords } from '../match/collect-command-words.ts';

// The words an offered rule holds a command to, such as git status for git status -s, or null for a
// command that no such rule can cover: one that runs a second command, or anything this can't read.
export function pickFirstWords(command: string): string | null {
  const [name, second] = collectCommandWords(command) ?? [];

  if (name === undefined) {
    return null;
  }

  const first = second === undefined || second.startsWith('-') ? [name] : [name, second];

  return first.some((word) => word === '' || /[\s*]/u.test(word)) ? null : first.join(' ');
}
