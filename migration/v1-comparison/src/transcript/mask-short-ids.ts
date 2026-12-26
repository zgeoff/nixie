// The places where v2 writes a short ID: an element's id or file attribute, a field of a result whose name
// ends in ID or is source, code in a sentence, the news of a forgotten message, and an item of the memory index. A task draws IDs
// while the conversation does, so which ID each draw gets changes from run to run.
const SHORT_ID_PLACES: readonly RegExp[] = [
  /(?<lead>\b(?:id|file)=")[a-z]{3}_[\da-z]{4}(?=")/gu,
  /(?<lead>"(?:\w*ID|source)":")[a-z]{3}_[\da-z]{4}(?=")/gu,
  /(?<lead>\bforgot message )[a-z]{3}_[\da-z]{4}\b/gu,
  /(?<lead>\[)mem_[\da-z]{4}(?=\])/gu,
  /(?<lead>`)[a-z]{3}_[\da-z]{4}(?=`)/gu,
];

// Replaces each of v2's short IDs in the text with the mark that v1's side uses for its own.
export function maskShortIDs(text: string): string {
  return SHORT_ID_PLACES.reduce(
    (masked, pattern) => masked.replaceAll(pattern, '$<lead><id>'),
    text,
  );
}
