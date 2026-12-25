const DRIVE_LETTER = /^[a-z]:/iu;

// Whether the path names a file inside a project's own folder, however it is joined to another.
export function isValidPath(path: string): boolean {
  return (
    !path.includes('\\') &&
    !path.includes('\0') &&
    !DRIVE_LETTER.test(path) &&
    path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
  );
}
