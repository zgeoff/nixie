// Text names the person nixie works for as {{ owner.name }}, or {{ owner.nameAtSentenceStart }} at the
// start of a sentence. The model reads the configured name in their place.
export function fillOwnerText(text: string, ownerName: string): string {
  const atSentenceStart = `${ownerName.charAt(0).toUpperCase()}${ownerName.slice(1)}`;

  return text
    .replaceAll('{{ owner.name }}', ownerName)
    .replaceAll('{{ owner.nameAtSentenceStart }}', atSentenceStart);
}
