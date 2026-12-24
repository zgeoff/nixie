const MARKED_BLOCK =
  /<(?:tool-result source="untrusted"|model-text) fence="(?<fence>[^"]+)">\n(?<text>[\s\S]*?)\n<\/(?:tool-result|model-text) fence="\k<fence>">/gu;

// Text that nixie also shows the model, such as a failed task's report, as a person reads it. nixie
// fences what came from outside, and what a model wrote, so the model takes neither for nixie's own
// words. The fence tells a person nothing, so only the text inside it stays.
export function formatMarkedText(text: string): string {
  return text.replaceAll(MARKED_BLOCK, (_block, _fence, inside: string) => inside);
}
