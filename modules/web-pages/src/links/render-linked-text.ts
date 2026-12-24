import type { MarkedTextPart } from '@heynixie/page-text';
import { escapeLinkTags } from './escape-link-tags.ts';

export interface PageLinks {
  // The page's final URL, whose host a link on the same site leaves out, or null for a text that is on
  // no site.
  readonly pageURL: string | null;

  // the target of each link mark by its index
  readonly targets: readonly string[];

  // the number of each target's link
  readonly numbers: ReadonlyMap<string, number>;
}

export interface LinkedTextLimits {
  // the most bytes of one part of the text, which a link tag never passes
  readonly textBytes: number;

  // the most characters of an off-site link's path that its tag shows
  readonly linkPathChars: number;
}

// a link tag's place in the text, in UTF-16 code units, which a cut never falls inside
export interface TagSpan {
  readonly start: number;
  readonly end: number;
}

export interface LinkedText {
  readonly text: string;
  readonly tags: readonly TagSpan[];
}

// The most tags of one text. A tag is far longer than the link that a page writes, so without a limit
// one page could fill the store.
const MOST_TAGS = 5000;

// A tag longer than one part shows as its ID alone, and an ID longer than one part shows nothing,
// so every tag fits in a part and the cut into parts always ends.
export function renderLinkedText(
  parts: readonly MarkedTextPart[],
  page: PageLinks,
  limits: LinkedTextLimits,
): LinkedText {
  const pageHost = page.pageURL === null ? null : (URL.parse(page.pageURL)?.hostname ?? null);
  const context = { pageHost, linkPathChars: limits.linkPathChars };
  const pieces: string[] = [];
  const tags: TagSpan[] = [];
  let length = 0;
  let plain = '';

  const addPiece = (piece: string): void => {
    pieces.push(piece);

    length += piece.length;
  };

  for (const part of parts) {
    if (typeof part === 'string') {
      plain += part;
      continue;
    }

    const tag =
      tags.length < MOST_TAGS ? pickFittingTag(part.link, page, context, limits.textBytes) : '';

    // The text on both sides of a link that shows nothing is one text.
    if (tag === '') {
      continue;
    }

    addPiece(escapeLinkTags(plain));

    plain = '';

    tags.push({ start: length, end: length + tag.length });

    addPiece(tag);
  }

  addPiece(escapeLinkTags(plain));

  return { text: pieces.join(''), tags };
}

interface TagContext {
  readonly pageHost: string | null;
  readonly linkPathChars: number;
}

function pickFittingTag(
  index: number,
  page: PageLinks,
  context: TagContext,
  limitBytes: number,
): string {
  const target = page.targets[index];
  const number = target === undefined ? undefined : page.numbers.get(target);

  if (target === undefined || number === undefined) {
    return '';
  }

  const tag = formatLinkTag(number, target, context);
  const shortTag = `[L${number}]`;

  if (Buffer.byteLength(tag) <= limitBytes) {
    return tag;
  }

  return Buffer.byteLength(shortTag) <= limitBytes ? shortTag : '';
}

// The tag of a link: its ID alone for a link on the page's own host, else its ID with the host and
// the start of the path.
function formatLinkTag(number: number, target: string, context: TagContext): string {
  const url = URL.parse(target);

  return url === null || url.hostname === context.pageHost
    ? `[L${number}]`
    : `[L${number} · ${url.hostname}${formatPathStart(url.pathname, context.linkPathChars)}]`;
}

// a URL parser leaves square brackets in a path as they are, and a bracket would end the tag early
function formatPathStart(path: string, limitChars: number): string {
  if (path === '/') {
    return '';
  }

  const shown = path.replaceAll('[', '%5B').replaceAll(']', '%5D');

  if (shown.length <= limitChars) {
    return shown;
  }

  let kept = '';

  for (const character of collectPathCharacters(shown)) {
    if (kept.length + character.length > limitChars) {
      break;
    }

    kept += character;
  }

  return `${kept}…`;
}

// a URL parser writes a character outside ASCII as the escapes of its UTF-8 bytes, and half of
// those escapes decodes to no character
function collectPathCharacters(path: string): string[] {
  return path.match(/%[c-f][\da-f](?:%[89ab][\da-f])+|%[\da-f]{2}|[\s\S]/giu) ?? [];
}
