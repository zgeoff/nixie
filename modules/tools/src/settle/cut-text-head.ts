// The first `chars` characters of the text, less one when the cut would split a surrogate pair.
export function cutTextHead(text: string, chars: number): string {
  const head = text.slice(0, chars);
  const last = head.codePointAt(head.length - 1);

  const isSplitPair =
    last !== undefined && last >= 0xd8_00 && last <= 0xdb_ff && head.length < text.length;

  return isSplitPair ? head.slice(0, -1) : head;
}
