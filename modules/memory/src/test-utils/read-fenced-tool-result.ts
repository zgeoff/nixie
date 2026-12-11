const outsideFence =
  /^<tool-result source="untrusted" fence="(?<fence>[0-9a-f]{12})">\n(?<text>.*)\n<\/tool-result fence="\k<fence>">$/su;

// The text inside the fence of an outside tool result, or null when the text holds no such fence.
export function readFencedToolResult(text: string | null): string | null {
  return text === null ? null : (outsideFence.exec(text)?.groups?.['text'] ?? null);
}
