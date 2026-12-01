// The SDK writes the note into its system prompt, as a paragraph of its own. A user message that
// quotes the note, such as a consent check's, is not read.
const deferredNotePattern =
  /(?:^|\n\n)The following deferred tools are now available via ToolSearch[^\n]*\n(?<names>(?:mcp__[^\n]+\n?)+)/u;

interface ModelRequestBody {
  readonly tools?: readonly { readonly name: string }[];
  readonly system?: unknown;
  readonly messages?: readonly { readonly role?: string; readonly content?: unknown }[];
}

// Every tool name a model request offers: the tools it sends in full, and the deferred tools that
// the note in its system prompt lists by name.
export function collectOfferedToolNames(body: ModelRequestBody): string[] {
  const loaded = body.tools?.map((tool) => tool.name) ?? [];

  const systemContents = [
    body.system,
    ...(body.messages ?? [])
      .filter((message) => message.role === 'system')
      .map((message) => message.content),
  ];

  const deferred = systemContents
    .flatMap((content) => collectTexts(content))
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
