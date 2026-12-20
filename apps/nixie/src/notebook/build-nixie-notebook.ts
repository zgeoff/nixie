import { notebook } from '@heynixie/notebook';

export interface NixieNotebookOptions {
  readonly assistantActorID: string;
}

// The notebook as the standard distribution wires it: the notebook is the assistant's, so the
// installation's assistant actor sees every note, private ones included.
export function buildNixieNotebook(options: NixieNotebookOptions) {
  return notebook({ assistantActorID: options.assistantActorID });
}
