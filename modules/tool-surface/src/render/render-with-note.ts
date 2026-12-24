// The sentence, then the user's note on their answer word for word, when they gave one.
export function renderWithNote(sentence: string, note: string | undefined): string {
  return note === undefined ? sentence : `${sentence} ${note}`;
}
