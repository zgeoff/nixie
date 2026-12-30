interface WhoseInput {
  readonly whose?: { readonly agentID: string } | 'system';
}

// The filter in the address bar, as a list's input: an agent's ID, system, or left out for every
// agent's items.
export function toWhoseInput(whose: string | undefined): WhoseInput {
  if (whose === undefined) {
    return {};
  }

  return { whose: whose === 'system' ? 'system' : { agentID: whose } };
}
