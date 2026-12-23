// Reads a list of origins, each a scheme, a host and a port with nothing after, or null when one is
// written another way.
export function parseLocalOrigins(text: string): readonly string[] | null {
  const origins = text.split(/[\s,]+/u).filter((origin) => origin.length > 0);

  return origins.every((origin) => isWebOrigin(origin)) ? origins : null;
}

function isWebOrigin(text: string): boolean {
  return /^https?:\/\//u.test(text) && URL.parse(text)?.origin === text;
}
