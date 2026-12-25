// Takes the bracket from each text of an outside page or mail that reads like a link tag, such as
// [L7 · bank.example], so every tag that the assistant sees is one that nixie wrote.
export function escapeLinkTags(text: string): string {
  return text.replaceAll(/\[(?=[\s\p{Cf}]*L[\s\p{Cf}]*\p{Nd})/giu, '(');
}
