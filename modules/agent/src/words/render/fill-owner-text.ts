import { toSentenceStart } from './to-sentence-start.ts';

// Text names the person nixie works for as {{ owner.name }}, or {{ owner.nameAtSentenceStart }} at the
// start of a sentence. The model reads the configured name in their place.
export function fillOwnerText(text: string, ownerName: string): string {
  return text
    .replaceAll('{{ owner.name }}', ownerName)
    .replaceAll('{{ owner.nameAtSentenceStart }}', toSentenceStart(ownerName));
}
