import { HostSilentError } from '@heynixie/sandbox';
import type { ImpPort, PinnedImage } from '../types.ts';
import { findPinnedDigest } from './find-pinned-digest.ts';
import { requirePinnedDigest } from './require-pinned-digest.ts';

// Makes impd hold the image under its name, at the reference's digest. impd may pull it first.
export async function addPinnedImage(
  port: ImpPort,
  image: PinnedImage,
  signal?: AbortSignal,
): Promise<void> {
  const digest = requirePinnedDigest(image);

  const images = await port.listImages(signal);

  const held = images.find((row) => row.name === image.name);

  if (held === undefined) {
    await createImpImage(port, { name: image.name, digest, ref: image.ref }, signal);

    return;
  }

  if (held.digest !== digest && findPinnedDigest(held.ref) !== digest) {
    throw new Error(
      `impd holds the image ${image.name} at ${held.digest} from ${held.ref}, not ${digest}`,
    );
  }
}

// impd's refusal names neither the image nor the reference, so the host owner could not tell which
// image to add.
async function createImpImage(
  port: ImpPort,
  image: Parameters<ImpPort['addImage']>[0],
  signal: AbortSignal | undefined,
) {
  try {
    await port.addImage(image, signal);
  } catch (error) {
    if (error instanceof HostSilentError) {
      throw error;
    }

    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`impd did not add the image ${image.name} from ${image.ref}: ${reason}`, {
      cause: error,
    });
  }
}
