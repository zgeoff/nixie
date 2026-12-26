import type { MountedFiles } from './types.ts';

// The text of a mounted file that holds one secret, without the newline that an editor leaves at its
// end. It joins the known ones before anything uses it, so the scrub finds it in whatever comes back.
export async function readMountedSecret(path: string, mounted: MountedFiles): Promise<string> {
  const text = await mounted.readText(path);

  const secret = text.trim();

  mounted.secrets.add(secret);

  return secret;
}
