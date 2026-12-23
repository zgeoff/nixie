import { collectCommandWords } from './collect-command-words.ts';

// Whether a command line is the words given, or those words with more after them, and nothing else
// that a shell would run.
export function isCommandCovered(first: string, command: string): boolean {
  const words = collectCommandWords(command);
  const wanted = first.normalize('NFC').split(' ');

  return words !== null && wanted.every((word, index) => words[index]?.normalize('NFC') === word);
}
