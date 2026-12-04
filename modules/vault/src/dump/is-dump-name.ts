const dumpNamePattern = /^[0-9a-f-]{36}\.tar\.zst$/u;

// Whether a name is one that nixie gave a dump, so a name read from a record never leaves the folder
export function isDumpName(name: string): boolean {
  return dumpNamePattern.test(name);
}
