// Whether a v1 tool pattern, whose * stands for any text, covers the whole name.
export function isGlobMatch(pattern: string, name: string): boolean {
  const [first = '', ...rest] = pattern.split('*');
  const last = rest.at(-1);

  if (!name.startsWith(first)) {
    return false;
  }

  if (last === undefined) {
    return name === first;
  }

  let at = first.length;

  for (const part of rest.slice(0, -1)) {
    const found = name.indexOf(part, at);

    if (found === -1) {
      return false;
    }

    at = found + part.length;
  }

  return name.length - last.length >= at && name.endsWith(last);
}
