// A fact's words as the assistant reads them in a line of nixie's own: on one line, and with no mark
// of an item in them, so they can't pass for a heading or for another item.
export function toOneLine(text: string): string {
  return text
    .replaceAll(/\s*[[\p{Cc}\p{Zl}\p{Zp}]--\t]\s*/gv, ' / ')
    .replaceAll(/\[(?=\s*mem_)/giu, '(');
}
