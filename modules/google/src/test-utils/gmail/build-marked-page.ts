import { formatLinkMark } from '@heynixie/page-text';
import type { PageText } from '@heynixie/page-text';

// Reads the HTML of a test, where [words](https://a.test/) is a link, in place of the program that reads
// HTML in a sandbox.
export function buildMarkedPage(bytes: Uint8Array, maxTextBytes: number): PageText {
  const links: string[] = [];

  const text = new TextDecoder()
    .decode(bytes)
    .replaceAll(
      /\[(?<words>[^\]]+)\]\((?<target>[^)]+)\)/gu,
      (_match, words: string, target: string) => {
        const known = links.indexOf(target);
        const index = known === -1 ? links.push(target) - 1 : known;

        return `${words} ${formatLinkMark(index)}`;
      },
    );

  return {
    text: text.slice(0, maxTextBytes),
    links,
    isCut: text.length > maxTextBytes,
  };
}
