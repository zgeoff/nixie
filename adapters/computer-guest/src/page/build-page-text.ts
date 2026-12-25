import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';

// A page's words with its blank space tidied, cut to the limit. A cut never leaves half a mark.
export function buildPageText(text: string, limit: number): string {
  const tidy = text
    .replaceAll(/[^\S\n]+/gu, ' ')
    .replaceAll(/ ?\n ?/gu, '\n')
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();

  if (tidy.length <= limit) {
    return tidy;
  }

  const cut = tidy.slice(0, limit);
  const open = cut.lastIndexOf(CONTROL_OPEN);

  return open > cut.lastIndexOf(CONTROL_CLOSE) ? cut.slice(0, open) : cut;
}
