import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import type { ListedTool } from '../types.ts';
import { buildToolForm } from './build-tool-form.ts';
import { toInputSchema } from './to-input-schema.ts';

const MAX_TOOLS = 200;
const MAX_FORM_BYTES = 64 * 1024;

// The names a rule and a request header both take.
const TOOL_NAME = /^[A-Za-z0-9._-]{1,128}$/u;

const toolSchema = z.object({
  name: z.string().regex(TOOL_NAME),
  description: z.string().optional(),
  inputSchema: jsonObjectSchema,
  annotations: z
    .object({
      readOnlyHint: z.boolean().optional(),
      destructiveHint: z.boolean().optional(),
      idempotentHint: z.boolean().optional(),
      openWorldHint: z.boolean().optional(),
    })
    .optional(),
});

// The tools of a listing that nixie can offer. It leaves out one whose name or form it can't check,
// or with a hint that isn't true or false, and throws on a listing that is wrong as a whole.
export function buildListedTools(listing: readonly JsonObject[]): readonly ListedTool[] {
  if (listing.length > MAX_TOOLS) {
    throw new Error(`the server lists more than ${MAX_TOOLS} tools`);
  }

  const names = listing
    .map((tool) => tool['name'])
    .filter((name) => typeof name === 'string' && TOOL_NAME.test(name));

  if (new Set(names).size !== names.length) {
    throw new Error('the server lists two tools with one name');
  }

  if (listing.some((tool) => toBytes(tool['inputSchema'] ?? null) > MAX_FORM_BYTES)) {
    throw new Error('the server lists a tool whose form is over 64 KiB');
  }

  return listing.flatMap((listed) => {
    const tool = toolSchema.safeParse(listed).data;
    const form = tool === undefined ? null : buildToolForm(tool.inputSchema);

    if (tool === undefined || form === null || toInputSchema(form) === null) {
      return [];
    }

    const words = tool.description?.trim() ?? '';

    return [
      {
        name: tool.name,
        description: words === '' ? 'The server says nothing about this tool.' : words,
        inputSchema: form,

        // A tool with no hint counts as one that changes things.
        isReadOnly: tool.annotations?.readOnlyHint === true,
      },
    ];
  });
}

function toBytes(value: unknown): number {
  return new Blob([JSON.stringify(value)]).size;
}
