const deferredNotePattern =
  /deferred tools are now available via ToolSearch[^\n]*\n(?<names>(?:mcp__[^\n]+\n?)+)/u;

interface ModelRequestBody {
  readonly tools?: readonly { readonly name: string }[];
  readonly messages?: readonly { readonly role?: string; readonly content?: unknown }[];
}

// Every tool name a model request offers: the tools it sends in full, and the deferred tools that
// the note in its messages lists by name.
export function collectOfferedToolNames(body: ModelRequestBody): string[] {
  const loaded = body.tools?.map((tool) => tool.name) ?? [];

  const note = deferredNotePattern.exec(
    JSON.stringify(body.messages ?? []).replaceAll(String.raw`\n`, '\n'),
  );

  const deferred = note?.groups?.['names']?.split('\n').filter((name) => name !== '') ?? [];

  return [...loaded, ...deferred];
}
