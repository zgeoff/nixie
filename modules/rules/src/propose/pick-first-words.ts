import { collectCommandWords } from '../match/collect-command-words.ts';

// The words an offered rule holds a command to, such as git status for git status -s, or null for a
// command that no such rule can cover: one that runs a second command, or anything this can't read. The
// card shows the words, so each holds only characters that read the same on it as in a shell.
export function pickFirstWords(command: string): string | null {
  const [name, second] = collectCommandWords(command) ?? [];

  if (name === undefined) {
    return null;
  }

  const first = second === undefined || second.startsWith('-') ? [name] : [name, second];

  return first.every((word) => /^[\w./:@%+~,-]+$/u.test(word)) ? first.join(' ') : null;
}
