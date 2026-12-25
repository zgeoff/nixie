// A typed text cut at a limit. The limits of memory count an emoji as one character, and a field's own
// maxLength counts it as two.
export function cutText(text: string, limit: number): string {
  return (text.match(/./gsu) ?? []).slice(0, limit).join('');
}
