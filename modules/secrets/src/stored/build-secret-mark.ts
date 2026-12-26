// The mark that takes a value's place, such as [password removed: acc_7k2d]. It says the noun that the
// value's placement gives, or else the kind of secret that its ref holds, and the short ID that its
// feature gave it. undefined without a short ID, so the value takes the plain mark.
export function buildSecretMark(
  ref: string,
  shortID: string | null,
  noun: string | null = null,
): string | undefined {
  if (shortID === null) {
    return undefined;
  }

  const kind = ref.slice(ref.indexOf('/') + 1, ref.lastIndexOf('/'));

  return `[${noun ?? kind} removed: ${shortID}]`;
}
