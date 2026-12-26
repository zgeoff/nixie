import { collectCommandWords } from './collect-command-words.ts';

// Whether a command line is the words given, or those words with more after them, and nothing else
// that a shell would run. Each word has to be written as the rule has it, because a shell can read
// another spelling, such as one in quotes, as another program.
export function isCommandCovered(first: string, command: string): boolean {
  const words = collectCommandWords(command);

  return words !== null && first.split(' ').every((word, index) => words[index] === word);
}
