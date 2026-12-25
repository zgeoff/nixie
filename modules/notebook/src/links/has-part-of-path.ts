export interface PartOfEdge {
  readonly from_id: string;
  readonly to_id: string;
}

// Whether part-of links lead from one note to another, through any number of notes. A link closes a
// loop when a path already leads back from its target.
export function hasPartOfPath(
  edges: readonly PartOfEdge[],
  startID: string,
  endID: string,
): boolean {
  const seen = new Set<string>();

  const waiting = [startID];

  while (waiting.length > 0) {
    const noteID = waiting.pop();

    if (noteID === endID) {
      return true;
    }

    if (noteID !== undefined && !seen.has(noteID)) {
      seen.add(noteID);
      waiting.push(...edges.filter((edge) => edge.from_id === noteID).map((edge) => edge.to_id));
    }
  }

  return false;
}
