// The name of one owner's index: the owner alone, or the owner and the index's own name.
export function toIndexName(owner: string, name: string | undefined): string {
  return name === undefined ? owner : `${owner}.${name}`;
}
