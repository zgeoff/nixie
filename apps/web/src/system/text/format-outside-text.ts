const OUTSIDE_BLOCK =
  /<tool-result source="untrusted" fence="(?<fence>[^"]+)">\n(?<text>[\s\S]*?)\n<\/tool-result fence="\k<fence>">/gu;

// Text that nixie also shows the model, such as a failed task's report, as a person reads it. nixie
// fences what came from outside, such as a provider's error, so the model never takes it for nixie's
// own words. The fence tells a person nothing, so only the text inside it stays.
export function formatOutsideText(text: string): string {
  return text.replaceAll(OUTSIDE_BLOCK, (_block, _fence, inside: string) => inside);
}
