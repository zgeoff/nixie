import type { ImpPort } from '../types.ts';

// An image as impd holds it: under a name, at the digest that its reference is pinned by.
export interface PinnedImage {
  readonly name: string;
  readonly ref: string;
}

export interface AddImageSignals {
  // Ends the read of what impd holds, which impd answers at once.
  readonly list: AbortSignal;

  // Ends the add, for which impd may pull the image. Left out, only impd's client limits it.
  readonly add?: AbortSignal | undefined;
}

// Makes impd hold the image under its name, at the reference's digest.
export async function addPinnedImage(
  port: ImpPort,
  image: PinnedImage,
  signals?: AddImageSignals,
): Promise<void> {
  const digest = findPinnedDigest(image.ref);

  if (digest === undefined) {
    throw new Error(`the image ${image.name} is not pinned by digest: ${image.ref}`);
  }

  const images = await port.listImages(signals?.list);

  const held = images.find((row) => row.name === image.name);

  if (held === undefined) {
    await createImpImage(port, { name: image.name, digest, ref: image.ref }, signals?.add);

    return;
  }

  if (held.digest !== digest && findPinnedDigest(held.ref) !== digest) {
    throw new Error(
      `impd holds the image ${image.name} at ${held.digest} from ${held.ref}, not ${digest}`,
    );
  }
}

function findPinnedDigest(ref: string): string | undefined {
  return /@(?<digest>sha256:[\da-f]{64})$/u.exec(ref)?.groups?.['digest'];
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
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`impd did not add the image ${image.name} from ${image.ref}: ${reason}`, {
      cause: error,
    });
  }
}
