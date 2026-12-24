import type { InstalledOperation } from '../kernel-parts.ts';

// The operation's sentence for a refusal. A throw leaves it out, so a refusal still settles as
// refused.
export function pickRefusalSentence(
  installed: InstalledOperation,
  refusal: unknown,
): { readonly sentence?: string } {
  const describeRefusal = installed.operation.describeRefusal;

  if (describeRefusal === undefined) {
    return {};
  }

  try {
    return { sentence: describeRefusal(refusal) };
  } catch {
    return {};
  }
}
