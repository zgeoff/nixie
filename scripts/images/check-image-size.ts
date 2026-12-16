import { $ } from 'bun';
import { isImageName } from './image-names.ts';
import { pickImageSizeVerdict } from './pick-image-size-verdict.ts';
import { sumManifestBytes } from './sum-manifest-bytes.ts';

// Each image stays within its budget in image-size-budgets.ts. The step passes the image's
// reference through IMAGE. The size is the compressed bytes that the registry holds for the image:
// its manifest's config and layers. Docker's own size field differs between its image stores.
async function runCLI(): Promise<void> {
  const image = process.argv.at(2);
  const reference = process.env['IMAGE'];

  if (image === undefined || !isImageName(image) || reference === undefined) {
    console.error('usage: IMAGE=<reference> check-image-size.ts <image>');

    process.exitCode = 2;

    return;
  }

  const printed = await $`docker buildx imagetools inspect --raw ${reference}`.text();

  const verdict = pickImageSizeVerdict(image, sumManifestBytes(JSON.parse(printed)));

  if (verdict !== null) {
    console.log(`::error::${verdict}`);

    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await runCLI();
}
