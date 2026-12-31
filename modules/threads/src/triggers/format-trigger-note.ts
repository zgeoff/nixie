interface NoteWords {
  readonly words: string;
  readonly setBy: string;
  readonly note: string;
}

// The one message that carries a trigger's note: what came, who set it and why.
export function formatTriggerNote(noted: NoteWords): string {
  return `${noted.words} The note on this trigger, set by ${noted.setBy}: ${noted.note}`;
}
