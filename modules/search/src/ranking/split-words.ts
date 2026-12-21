// Every run of letters, marks and digits, function words too.
export function splitWords(text: string): readonly string[] {
  return text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}
