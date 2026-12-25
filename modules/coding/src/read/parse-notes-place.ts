export interface NotesPlace {
  // The place of the next note in the log, and the part of it to begin at.
  readonly seq: number;
  readonly part: number;
}

const PLACE = /^(?<seq>[1-9]\d{0,15})\.(?<part>[1-9]\d{0,5})$/u;

export function parseNotesPlace(text: string): NotesPlace | null {
  const groups = PLACE.exec(text)?.groups;
  const seq = Number(groups?.['seq'] ?? Number.NaN);
  const part = Number(groups?.['part'] ?? Number.NaN);

  return Number.isSafeInteger(seq) && Number.isSafeInteger(part) ? { seq, part } : null;
}
