import { z } from 'zod';
import type { ScriptedBody } from './types.ts';

export interface ToolResult {
  readonly input: Readonly<Record<string, unknown>>;

  // the JSON the tool returned, or null for a result that holds none, such as a refused call's
  readonly value: unknown;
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
  content: z.union([z.string(), textPartsSchema]),
});

// The results in the request of the calls to one tool, oldest first. Each is matched to its call by
// ID, so a message that quotes a result can't stand in for one.
export function collectToolResults(body: ScriptedBody, name: string): ToolResult[] {
  const blocks = (body.messages ?? []).flatMap(
    (message) => z.array(z.unknown()).safeParse(message.content).data ?? [],
  );

  const results = blocks.flatMap((block) => toolResultSchema.safeParse(block).data ?? []);

  return blocks
    .flatMap((block) => toolUseSchema.safeParse(block).data ?? [])
    .filter((use) => use.name === name)
    .flatMap((use) =>
      results
        .filter((result) => result.tool_use_id === use.id)
        .map((result) => ({ input: use.input, value: parseResultJSON(result.content) })),
    );
}

// A result is one line of JSON, then a block for each text that came from outside nixie.
function parseResultJSON(content: string): unknown {
  try {
    return JSON.parse(content.split('\n', 1)[0] ?? '');
  } catch {
    return null;
  }
}
