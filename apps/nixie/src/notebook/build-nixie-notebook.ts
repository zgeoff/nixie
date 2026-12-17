import { notebook } from '@heynixie/notebook';

// The notebook operations the assistant's tools reach, as v1's notebook tools did. A note's version
// history stays the owner's.
export const NOTEBOOK_REACH = [
  'notebook.write',
  'notebook.edit',
  'notebook.read',
  'notebook.list',
  'notebook.find',
  'notebook.link',
  'notebook.retire',
  'notebook.forget',
] as const;

export interface NixieNotebookOptions {
  readonly readAssistantActorID: () => string;
}

// The notebook as the standard distribution wires it: the notebook is the assistant's, so the
// installation's assistant actor sees every note, private ones included. The host binds that actor
// after the features are built, so the notebook reads it on each call.
export function buildNixieNotebook(options: NixieNotebookOptions) {
  return notebook({ assistantActorID: options.readAssistantActorID });
}
