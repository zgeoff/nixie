// The names a search query leaves out, because nearly every text holds them: the owner's name, when
// the deployment sets one.
export function buildExcludedNames(ownerName: string | null): readonly string[] {
  return ownerName === null ? [] : [ownerName];
}
