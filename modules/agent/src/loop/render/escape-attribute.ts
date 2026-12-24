// Every character that ends a line, in any reader the model's text passes through.
const LINE_BREAKS = /[\n\v\f\r\u{85}\u{2028}\u{2029}]/gu;

// A value from outside nixie, such as a file's name, inside the quotes of an attribute.
export function escapeAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll(LINE_BREAKS, (found) => `&#${String(found.codePointAt(0))};`);
}
