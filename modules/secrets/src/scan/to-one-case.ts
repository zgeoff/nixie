// One spelling for every letter case of a text. Each letter goes by itself, because the lower case of a
// whole word depends on where a letter stands, as with the Greek sigma.
export function toOneCase(text: string): string {
  return Array.from(text, (char) => char.toUpperCase().toLowerCase()).join('');
}
