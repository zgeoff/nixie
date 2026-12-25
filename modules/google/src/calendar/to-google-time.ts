// A time of an event, as Google takes it.
export function toGoogleTime(
  text: string,
): { readonly date: string } | { readonly dateTime: string } {
  return text.includes('T') ? { dateTime: text } : { date: text };
}
