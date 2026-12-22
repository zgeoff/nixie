import type { ImpPort } from '../types.ts';

// An image as impd holds it: under a name, at the digest that its reference is pinned by.
export interface PinnedImage {
  readonly name: string;
  readonly ref: string;
}

// Makes impd hold the image under its name, at the reference's digest.
export async function addPinnedImage(port: ImpPort, image: PinnedImage): Promise<void> {
  const digest = findPinnedDigest(image.ref);

  if (digest === undefined) {
    throw new Error(`the image ${image.name} is not pinned by digest: ${image.ref}`);
  }

  const images = await port.listImages();

  const held = images.find((row) => row.name === image.name);

  if (held === undefined) {
    await createImpImage(port, { name: image.name, digest, ref: image.ref });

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
async function createImpImage(port: ImpPort, image: Parameters<ImpPort['addImage']>[0]) {
  try {
    await port.addImage(image);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`impd did not add the image ${image.name} from ${image.ref}: ${reason}`, {
      cause: error,
    });
  }
}
