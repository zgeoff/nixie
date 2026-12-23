import { readFile } from 'node:fs/promises';

// The text of a mounted file that holds one secret, without the newline that an editor leaves at its
// end. It joins the known ones before anything uses it, so the scrub finds it in whatever comes back.
export async function readMountedSecret(
  path: string,
  mountedSecrets: Set<string>,
): Promise<string> {
  const text = await readFile(path, 'utf8');

  const secret = text.trim();

  mountedSecrets.add(secret);

  return secret;
}
