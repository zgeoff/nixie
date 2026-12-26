// Every run of letters, marks and digits, function words too. NFKC folds a full-width "４２" into
// the "42" a query types, which the index's tokenizer leaves apart.
export function splitWords(text: string): readonly string[] {
  return text.normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}
