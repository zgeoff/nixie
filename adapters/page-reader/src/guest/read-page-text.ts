import { pickBodyKind, stripLinkMarks } from '@heynixie/page-text';
import type { PageText } from '@heynixie/page-text';
import type { PageHead } from '../protocol/page-head-schema.ts';
import { buildReadableText } from './build-readable-text.ts';
import { buildTextWithinLimit } from './build-text-within-limit.ts';

// The address of a document that has none, against which only a whole address resolves.
const NO_ADDRESS = 'about:blank';

// Reads the text and the links of a page from its body, with no request.
export function readPageText(head: PageHead, body: Uint8Array): PageText {
  const text = makeTextDecoder(head.contentType).decode(body);

  const readable =
    pickBodyKind(head.contentType) === 'html'
      ? buildReadableText(text, new URL(head.url ?? NO_ADDRESS))
      : { text: stripLinkMarks(text), links: [] };

  return buildTextWithinLimit(readable, head.maxTextBytes);
}

function makeTextDecoder(contentType: string): TextDecoder {
  const charset = /charset="?(?<label>[\w-]+)"?/iu.exec(contentType)?.groups?.['label'] ?? 'utf8';

  // TextDecoder takes any WHATWG label at runtime, but its type narrows to a fixed list.
  try {
    const decoder: unknown = Reflect.construct(TextDecoder, [charset]);

    return decoder instanceof TextDecoder ? decoder : new TextDecoder();
  } catch {
    return new TextDecoder();
  }
}
