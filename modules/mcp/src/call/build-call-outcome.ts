import { buildSchemaParser } from '@heynixie/tools/definition';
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
      result: { text: cutText(texts.join('\n\n'), textLimitChars) },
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

  const lines = [
    cutText(texts.join('\n\n'), textLimitChars),
    ...(dropped > 0 ? [`[${String(dropped)} other blocks were dropped]`] : []),
  ].filter((line) => line !== '');

  return {
    status: 'ok',
    result: { text: lines.join('\n\n') },
    ...(images.length === 0 ? {} : { images }),
  };
}

function cutText(text: string, limitChars: number): string {
  if (text.length <= limitChars) {
    return text;
  }

  const total = text.length.toLocaleString('en-US');
  const shown = limitChars.toLocaleString('en-US');

  // a code point past the basic plane that starts at the last kept unit would lose its second half
  const keptChars = (text.codePointAt(limitChars - 1) ?? 0) > 0xff_ff ? limitChars - 1 : limitChars;

  return `${text.slice(0, keptChars)}\n[the server returned ${total} characters; the first ${shown} are shown]`;
}
