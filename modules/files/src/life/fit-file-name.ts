// The name a file keeps: the part after its last slash or backslash, with a space for each control
// character, cut to 255 characters, and file when nothing is left.
export function fitFileName(given: string): string {
  const own = given.split(/[/\\]/u).at(-1) ?? '';

  // the u flag counts whole characters, so the cut never leaves half of one
  const name = /^.{0,255}/su.exec(own.replaceAll(/\p{Cc}/gu, ' '))?.[0] ?? '';

  return name.trim() === '' ? 'file' : name;
}
