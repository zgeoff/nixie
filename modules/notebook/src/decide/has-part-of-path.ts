export interface PartOfEdge {
  readonly fromNoteID: string;
  readonly toNoteID: string;
}

// Whether the part-of links already lead from one note to another, through any number of notes.
// Linking a note as part of another closes a cycle when a path already leads back.
export function hasPartOfPath(
  edges: readonly PartOfEdge[],
  startNoteID: string,
  endNoteID: string,
): boolean {
  const seen = new Set<string>();

  const waiting = [startNoteID];

  while (waiting.length > 0) {
    const noteID = waiting.pop();

    if (noteID === endNoteID) {
      return true;
    }

    if (noteID !== undefined && !seen.has(noteID)) {
      seen.add(noteID);

      waiting.push(
        ...edges.filter((edge) => edge.fromNoteID === noteID).map((edge) => edge.toNoteID),
      );
    }
  }

  return false;
}
