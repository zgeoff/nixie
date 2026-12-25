import { formatLinkMark, stripLinkMarks } from '@heynixie/page-text';
import type { LinkedText } from '../types.ts';

// An http or https address in a text. One that stands alone on its line is taken whole, so its last
// characters stay as the sender wrote them. Any other stops at a space, a quote or a closing bracket, and
// leaves out the punctuation that ends a sentence.
const ADDRESS =
  /(?<=^[ \t]{0,20})https?:\/\/\S+(?=[ \t]{0,20}$)|https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?]/gimu;

// Marks each address of a plain text as a link, whose tag stands in its place.
export function collectMailLinks(text: string): LinkedText {
  const numbers = new Map<string, number>();

  const marked = stripLinkMarks(text).replaceAll(ADDRESS, (address) => {
    const number = numbers.get(address) ?? numbers.size;

    numbers.set(address, number);

    return formatLinkMark(number);
  });

  return { text: marked, links: [...numbers.keys()] };
}
