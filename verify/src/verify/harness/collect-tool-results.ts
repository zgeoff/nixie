import { z } from 'zod';
import type { ScriptedBody } from './types.ts';

export interface ToolResult {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;

  // the JSON the tool returned, or null for a result that holds none, such as a refused call's
  readonly value: unknown;

  // the whole result, with each text that came from outside nixie
  readonly text: string;
}

const toolUseSchema = z.looseObject({
  type: z.literal('tool_use'),
  id: z.string(),
  name: z.string(),
  input: z.record(z.string(), z.unknown()),
});

const textPartSchema = z.looseObject({ text: z.string().default('') });

const textPartsSchema = z
  .array(textPartSchema)
  .transform((parts) => parts.map((part) => part.text).join(''));

const toolResultSchema = z.looseObject({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  is_error: z.boolean().optional(),
  content: z.union([z.string(), textPartsSchema]).default(''),
});

// A name picks every call of the tool. A pattern picks the latest call of each tool that it matches.
export function collectToolResults(body: ScriptedBody, name: string | RegExp): ToolResult[] {
  const blocks = (body.messages ?? []).flatMap(
    (message) => z.array(z.unknown()).safeParse(message.content).data ?? [],
  );

  const results = blocks.flatMap((block) => toolResultSchema.safeParse(block).data ?? []);

  const uses = blocks
    .flatMap((block) => toolUseSchema.safeParse(block).data ?? [])
    .filter((use) => (typeof name === 'string' ? use.name === name : name.test(use.name)));

  return uses
    .filter(
      (use) =>
        typeof name === 'string' || uses.findLast((other) => other.name === use.name) === use,
    )
    .flatMap((use) =>
      results
        .filter((result) => result.tool_use_id === use.id)
        .map((result) => ({
          name: use.name,
          input: use.input,
          value: result.is_error === true ? null : parseResultJSON(result.content),
          text: result.content,
        })),
    );
}

// A result is one line of JSON, then a block for each text that came from outside nixie. The JSON
// names the block in place of the text, which goes back where it was.
function parseResultJSON(content: string): unknown {
  const texts = new Map(
    [
      ...content.matchAll(
        /^<tool-result [^\n]*fence="(?<fence>[\w-]+)">\n(?<text>.*?)\n<\/tool-result fence="\k<fence>">$/gmsu,
      ),
    ].map((block) => [
      `(text from outside nixie, in the block fenced ${String(block.groups?.['fence'])})`,
      block.groups?.['text'],
    ]),
  );

  const putBack = (_key: string, value: unknown): unknown =>
    typeof value === 'string' ? (texts.get(value) ?? value) : value;

  try {
    return JSON.parse(content.split('\n', 1)[0] ?? '', putBack);
  } catch {
    return null;
  }
}
