import { encodeFrame, makeFrameDecoder } from '@heynixie/wire';
import invariant from 'tiny-invariant';
import type { PageAnswer } from '../protocol/page-answer-schema.ts';
import { pageHeadSchema } from '../protocol/page-head-schema.ts';
import { readPageText } from './read-page-text.ts';

// The host bounds what it sends, and the sandbox bounds this program's memory.
const decode = makeFrameDecoder(Number.MAX_SAFE_INTEGER);
const messages: Uint8Array[] = [];

for await (const chunk of Bun.stdin.stream()) {
  messages.push(...decode(chunk));

  if (messages.length === 2) {
    break;
  }
}

const [head, body] = messages;

invariant(head !== undefined && body !== undefined, 'the input closed before the page arrived');

const asked: unknown = JSON.parse(new TextDecoder().decode(head));
const page = readPageText(pageHeadSchema.parse(asked), body);
const answer: PageAnswer = { links: [...page.links], isCut: page.isCut };

const encoder = new TextEncoder();

const written = [JSON.stringify(answer), page.text].map((text) =>
  encodeFrame(encoder.encode(text)),
);

await Bun.write(Bun.stdout, new Blob(written));

process.exit(0);
