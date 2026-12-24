// What a model reads of the one tool that runs a script. It stays under 900 characters, because it goes
// with every request.
export const EXECUTE_DESCRIPTION = [
  'Runs a JavaScript program against nixie, and returns what the program returns and what it did.',
  'Use it when a job takes several calls, or needs a small part of a lot: one program can read many things, pick some and act on them.',
  'Write the body of an async function, and call each function in full: await nixie.<area>.<name>(input).',
  'Start with await nixie.scripts.help({ area }), which gives the functions of an area and their input.',
  "Example: const notes = await nixie.notebook.find({ text: 'garden' }); return notes.map((note) => note.title);",
  'Use Promise.all for calls that need nothing of each other. A call that is refused throws an Error with a kind and a message.',
  'It has no fetch, file or timer.',
].join(' ');
