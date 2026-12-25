// What a refusal says of an attempt that made a change before Google refused the rest.
export function pickEarlierChange(hasChanged: boolean): { readonly mayHaveChanged?: true } {
  return hasChanged ? { mayHaveChanged: true } : {};
}
