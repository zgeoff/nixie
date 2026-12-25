export interface TagState {
  readonly tag: string;
  readonly digest: string;

  // the digest the tag names now, or null when the repository has no such tag
  readonly current: string | null;
}

// Why these images can't take their tags, or null. A tag that a deployment may pin never moves.
export function pickTagRefusal(images: readonly TagState[]): string | null {
  const moved = images.find((image) => image.current !== null && image.current !== image.digest);

  return moved === undefined
    ? null
    : `${moved.tag} already names ${String(moved.current)}, so it can't name ${moved.digest}`;
}
