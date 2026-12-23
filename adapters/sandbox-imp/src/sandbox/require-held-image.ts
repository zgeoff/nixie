import type { ImpPort } from '../types.ts';

// Settles when impd holds an image that nixie has no reference for, and so can't add.
export async function requireHeldImage(
  port: ImpPort,
  name: string,
  signal: AbortSignal,
): Promise<void> {
  const images = await port.listImages(signal);

  if (!images.some((row) => row.name === name)) {
    throw new Error(`impd holds no image named ${name}, and nixie has no reference to add it from`);
  }
}
