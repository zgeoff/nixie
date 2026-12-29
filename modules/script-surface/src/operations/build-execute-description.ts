import { SHOW_HELP } from '../constants.ts';

export interface ExecuteWords {
  // What the thread can do with nixie, each as a phrase that follows "You can".
  readonly abilities: readonly string[];

  // A script that the thread could run, or null for none.
  readonly example: string | null;
}

const LISTED = new Intl.ListFormat('en-GB');

// What a model reads of the one tool that runs a script. The list of its functions follows.
export function buildExecuteDescription(words: ExecuteWords): string {
  return [
    'Runs a JavaScript script against nixie, and returns what the script returns and what it did.',
    'Use it when a job takes several calls, or needs a small part of a lot: one script can read many things, pick some and act on them.',
    ...(words.abilities.length === 0 ? [] : [`You can ${LISTED.format(words.abilities)}.`]),
    'Write the body of an async function. You can call a function as await nixie.<area>.<name>(input).',
    'Ordinary JavaScript works. Destructure nixie, give an area a short name, or pass a function on.',
    'Write out each function name so nixie can list the functions before the script starts.',
    ...(words.example === null ? [] : [`Example: ${words.example}`]),
    'Use Promise.all for calls that need nothing of each other. A call that is refused throws an Error with a kind and a message.',
    SHOW_HELP,
    'It has no fetch, file or timer.',
  ].join(' ');
}
