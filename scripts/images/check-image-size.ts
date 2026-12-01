import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseStepCommand } from '../lib/parse-step-command.ts';
import { imageNames, isImageName } from './image-names.ts';
import { pickImageSizeVerdict } from './pick-image-size-verdict.ts';
import { sumManifestBytes } from './sum-manifest-bytes.ts';

// Each image stays within its budget in image-size-budgets.ts. The step passes the image's
// reference through IMAGE. The size is the compressed bytes that the registry holds for the image:
// its manifest's config and layers. Docker's own size field differs between its image stores.
async function runCLI(): Promise<void> {
  const command = parseStepCommand(
    'check-image-size.ts',
    [{ choices: imageNames }],
    process.argv.slice(2),
  );

  if (!command.isValid) {
    console.error(command.usage);

    process.exitCode = 2;

    return;
  }

  const [image] = command.values;

  if (image === undefined || !isImageName(image)) {
    console.error('usage: check-image-size.ts <image>');

    process.exitCode = 2;

    return;
  }

  const reference = getStepEnv(process.env, 'IMAGE');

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
