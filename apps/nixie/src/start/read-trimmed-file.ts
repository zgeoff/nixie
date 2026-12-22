import { readFile } from 'node:fs/promises';

// The text of a file that holds one secret, without the newline that an editor leaves at its end.
export async function readTrimmedFile(path: string): Promise<string> {
  const text = await readFile(path, 'utf8');

  return text.trim();
}
