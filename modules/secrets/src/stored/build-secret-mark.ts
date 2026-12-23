// The mark that takes a value's place, such as [password removed: acc_7k2d]. It names the kind of
// secret that its ref holds, and the short ID that its feature gave it. undefined without one, so the
// value takes the plain mark.
export function buildSecretMark(ref: string, shortID: string | null): string | undefined {
  if (shortID === null) {
    return undefined;
  }

  const kind = ref.slice(ref.indexOf('/') + 1, ref.lastIndexOf('/'));

  return `[${kind} removed: ${shortID}]`;
}
