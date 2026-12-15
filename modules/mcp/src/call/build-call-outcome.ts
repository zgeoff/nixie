import { buildSchemaParser, resultCeilingChars } from '@heynixie/tools/definition';
import type { ToolImage, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ToolForm } from '../types';

const jsonObjectSchema = z.record(z.string(), z.json());

// What the proxy reads of a server's answer to tools/call. Every field is outside content.
const serverResultSchema = z.object({
  content: z.array(z.unknown()).default([]),
  structuredContent: jsonObjectSchema.optional(),
  isError: z.boolean().optional(),
});

const textBlockSchema = z.object({ type: z.literal('text'), text: z.string() });

const imageBlockSchema = z.object({
  type: z.literal('image'),
  data: z.string(),
  mimeType: z.string(),
});

// A tool whose pinned form has no output schema returns `{ text }`: the text blocks joined by a
// blank line, the image blocks as images, and a last line that counts every block the proxy drops.
// A text past the limit is cut, and so is a server's error text. Structured content is never cut.
export function buildCallOutcome(
  tool: string,
  form: ToolForm,
  answer: unknown,
  textLimitChars: number,
): ToolOutcome {
  const parsed = serverResultSchema.safeParse(answer);

  if (!parsed.success) {
    return { status: 'error', message: `${tool} answered in a form that nixie cannot read` };
  }

  const content = parsed.data.content;
  const structuredContent = parsed.data.structuredContent;
  const isError = parsed.data.isError;
  const texts = content.flatMap((block) => textBlockSchema.safeParse(block).data?.text ?? []);

  const images = content.flatMap((block): ToolImage[] => {
    const image = imageBlockSchema.safeParse(block).data;

    return image === undefined
      ? []
      : [{ mediaType: image.mimeType, bytes: Buffer.from(image.data, 'base64') }];
  });

  const dropped = content.length - texts.length - images.length;

  if (isError === true) {
    return {
      status: 'ok',
      result: { text: cutText(texts.join('\n\n'), '', textLimitChars) },
      isError: true,
    };
  }

  if (form.outputSchema !== null) {
    if (structuredContent === undefined) {
      return { status: 'error', message: `${tool} answered with no structured content` };
    }

    if (!buildSchemaParser(form.outputSchema)(structuredContent).isValid) {
      return { status: 'error', message: `${tool} answered outside its output schema` };
    }

    return { status: 'ok', result: structuredContent, ...(images.length === 0 ? {} : { images }) };
  }

  // the notice of dropped blocks is nixie's own, so the cut counts only what the server returned
  const droppedNotice = dropped > 0 ? `\n\n[${String(dropped)} other blocks were dropped]` : '';

  return {
    status: 'ok',
    result: { text: cutText(texts.join('\n\n'), droppedNotice, textLimitChars) },
    ...(images.length === 0 ? {} : { images }),
  };
}

// Keeps the head of the text that fits the limit and the ceiling of a result as JSON, which a text
// of quotes or backslashes can pass long before the limit, and ends with the total the server
// returned. The tail is the notice that nixie adds, which the cut never counts.
function cutText(text: string, tail: string, limitChars: number): string {
  if (
    text.length <= limitChars &&
    JSON.stringify({ text: text + tail }).length <= resultCeilingChars
  ) {
    return text + tail;
  }

  const total = text.length.toLocaleString('en-US');

  const build = (kept: number): string =>
    `${text.slice(0, kept)}\n[the server returned ${total} characters; the first ${kept.toLocaleString('en-US')} are shown]${tail}`;

  let low = 0;
  let high = Math.min(limitChars, text.length);

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (JSON.stringify({ text: build(middle) }).length <= resultCeilingChars) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return build(low);
}
