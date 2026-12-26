import { collectCommandWords } from '../match/collect-command-words.ts';

// A shell reads ~+ and ~- as the folder it is in or was in, so the same words would run another file.
const PLAIN_WORD = /^(?!~[^/])[\w./:@%+~,-]+$/u;

// The words an offered rule holds a command to, such as git status for git status -s, or null for a
// command that no such rule can cover: one that runs a second command, or anything this can't read. The
// card shows the words, so each holds only characters that read the same on it as in a shell.
export function pickFirstWords(command: string): string | null {
  const [name, second] = collectCommandWords(command) ?? [];

  if (name === undefined) {
    return null;
  }

  const first = second === undefined || second.startsWith('-') ? [name] : [name, second];

  return first.every((word) => PLAIN_WORD.test(word)) ? first.join(' ') : null;
}
