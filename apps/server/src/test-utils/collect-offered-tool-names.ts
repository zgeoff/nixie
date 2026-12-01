// The SDK writes the note as a block of its own, so it opens the text of a message. A message that
// quotes the note, such as a consent check's, holds it mid-text.
const deferredNotePattern =
  /^\s*(?:<system-reminder>\s*)?The following deferred tools are now available via ToolSearch[^\n]*\n(?<names>(?:mcp__[^\n]+\n?)+)/u;

interface ModelRequestBody {
  readonly tools?: readonly { readonly name: string }[];
  readonly messages?: readonly { readonly role?: string; readonly content?: unknown }[];
}

// Every tool name a model request offers: the tools it sends in full, and the deferred tools that
// the note in its messages lists by name.
export function collectOfferedToolNames(body: ModelRequestBody): string[] {
  const loaded = body.tools?.map((tool) => tool.name) ?? [];

  const deferred = (body.messages ?? [])
    .flatMap((message) => collectTexts(message.content))
    .flatMap((text) => deferredNotePattern.exec(text)?.groups?.['names']?.split('\n') ?? [])
    .filter((name) => name !== '');

  return [...loaded, ...deferred];
}

function collectTexts(content: unknown): string[] {
  if (typeof content === 'string') {
    return [content];
  }

  if (!Array.isArray(content)) {
    return [];
  }

  return content.flatMap((block: unknown) =>
    typeof block === 'object' && block !== null && 'text' in block && typeof block.text === 'string'
      ? [block.text]
      : [],
  );
}
