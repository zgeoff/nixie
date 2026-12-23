import { open, rename } from 'node:fs/promises';
import { dirname } from 'node:path';

// Resolves once the whole text is on the disk under its name. A reader finds the whole text or none.
export async function writeTextWhole(path: string, text: string): Promise<void> {
  const partial = `${path}.partial`;

  const file = await open(partial, 'w', 0o600);

  try {
    await file.writeFile(text);
    await file.sync();
  } finally {
    await file.close();
  }

  await rename(partial, path);

  const folder = await open(dirname(path), 'r');

  try {
    await folder.sync();
  } finally {
    await folder.close();
  }
}
