// The random parts of a transcript, each with the mark that takes its place. Two runs of one
// conversation draw different values for each, and every other part of the text stays the same.
const MASKS: readonly { readonly pattern: RegExp; readonly mark: string }[] = [
  { pattern: /\b[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\b/gu, mark: '<uuid>' },

  // the IDs of v1's system messages, pasted text and pictures, and its fences, which v1 writes only
  // as these two attributes
  { pattern: /\b(?<attribute>id|fence)="[\da-f]{12}"/gu, mark: '$<attribute>="<hex>"' },

  // the ID of a v2 picture or file, which is its message's ID and its place in the message
  { pattern: /\bid="[\da-f]{12}-\d+"/gu, mark: 'id="<hex>"' },

  // the fence of a block of words from outside in v2, and what points at it. The block's number stays,
  // so a pointer to another block still counts as a difference.
  {
    pattern: /\b(?<before>fence="|block fenced )[\da-f]{12}-(?<block>\d+)\b/gu,
    mark: '$<before><hex>-$<block>',
  },

  // the short IDs that the recorder draws in place of v1's random ones
  { pattern: /\bzq\d{8}\b/gu, mark: '<id>' },
];

// Replaces each random ID in the text with a mark, so two runs of one conversation give the same text.
export function maskRandomIDs(text: string): string {
  return MASKS.reduce((masked, mask) => masked.replaceAll(mask.pattern, mask.mark), text);
}
