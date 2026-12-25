export interface ExecuteWords {
  // What the thread can do with nixie, each as a phrase that follows "You can".
  readonly abilities: readonly string[];

  // Whether a script finds notes, which the example does.
  readonly canFindNotes: boolean;
}

const LISTED = new Intl.ListFormat('en-GB');

// What a model reads of the one tool that runs a script. The list of its functions follows.
export function buildExecuteDescription(words: ExecuteWords): string {
  return [
    'Runs a JavaScript script against nixie, and returns what the script returns and what it did.',
    'Use it when a job takes several calls, or needs a small part of a lot: one script can read many things, pick some and act on them.',
    ...(words.abilities.length === 0 ? [] : [`You can ${LISTED.format(words.abilities)}.`]),
    'Write the body of an async function, and call each function in full: await nixie.<area>.<name>(input).',
    ...(words.canFindNotes
      ? [
          "Example: const notes = await nixie.notebook.find({ text: 'garden' }); return notes.map((note) => note.title);",
        ]
      : []),
    'Use Promise.all for calls that need nothing of each other. A call that is refused throws an Error with a kind and a message.',
    'It has no fetch, file or timer.',
  ].join(' ');
}
