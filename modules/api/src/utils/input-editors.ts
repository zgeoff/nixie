import type { InputEdit, InputEditRequest } from '@heynixie/policy/action';

// What a feature adds to the approval of its own tool's call: the edited input of a call that the
// user edited on the card, or `none` for a tool that is not its own.
export type InputEditor = (request: InputEditRequest) => InputEdit;

let added: readonly InputEditor[] = [];

// The server sets the list at the start of each server, before any part starts. A feature that is
// off adds none.
export const inputEditors = {
  set: (editors: readonly InputEditor[]): void => {
    added = editors;
  },
  list: (): readonly InputEditor[] => added,
};
