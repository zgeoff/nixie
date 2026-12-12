import { z } from 'zod';

// The name the model calls the loop harness's search tool by, which loads a deferred tool.
const searchToolName = 'mcp__nixie__tool_search';
const nixiePrefix = 'mcp__nixie__';
const deferredToolSchema = z.looseObject({ name: z.string(), defer_loading: z.literal(true) });
const referenceSchema = z.looseObject({ type: z.literal('tool_reference'), tool_name: z.string() });

interface SearchedBody {
  readonly tools?: readonly unknown[];
  readonly messages?: readonly { readonly content: unknown }[];
}

// The search call that loads a tool before the model calls it, when the request offers the tool
// deferred and no search result in it has loaded the tool yet; null when the call may go now.
export function pickSearchCall(
  toolName: string,
  body: SearchedBody,
): { readonly name: string; readonly input: { readonly query: string } } | null {
  const isDeferred = (body.tools ?? []).some(
    (tool) => deferredToolSchema.safeParse(tool).data?.name === toolName,
  );

  const isLoaded = (body.messages ?? [])
    .flatMap((message) => z.array(z.unknown()).safeParse(message.content).data ?? [])
    .flatMap((block: unknown) => {
      const content = z.looseObject({ content: z.array(z.unknown()) }).safeParse(block).data;

      return content?.content ?? [];
    })
    .some((block) => referenceSchema.safeParse(block).data?.tool_name === toolName);

  if (!isDeferred || isLoaded) {
    return null;
  }

  return {
    name: searchToolName,
    input: { query: toolName.replace(nixiePrefix, '').replaceAll('_', ' ') },
  };
}
