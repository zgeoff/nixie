import { isRecord } from '@zgeoff/std';
import { $ } from 'bun';
import { getStepEnv } from '../lib/get-step-env.ts';
import { parseImage } from './parse-image.ts';
import { pickTagRefusal } from './pick-tag-refusal.ts';

// The sandbox images first and nixie last, so nobody finds a nixie version whose images are untagged.
const TAG_ORDER = ['CODE', 'COMPUTER', 'DRAW', 'BACKUP', 'NIXIE'] as const;

// Gives each image the release's version tag. It refuses before it tags anything when a repository
// already gives the version to another digest, so no tag that a deployment may pin ever moves. A tag
// already on its digest stays as it is, so a rerun finishes a release that is partly tagged.
async function runCLI(): Promise<void> {
  const version = getStepEnv(process.env, 'VERSION');

  const images = TAG_ORDER.map((name) => {
    const ref = getStepEnv(process.env, name);
    const image = parseImage(ref);

    return { ref, digest: image.digest, tag: `${image.repository}:${version}` };
  });

  const states = await Promise.all(
    images.map(async (image) => {
      const current = await readTagDigest(image.tag);

      return { ref: image.ref, digest: image.digest, tag: image.tag, current };
    }),
  );

  const refusal = pickTagRefusal(states);

  if (refusal !== null) {
    throw new Error(refusal);
  }

  for (const image of states.filter((state) => state.current === null)) {
    await $`docker buildx imagetools create --prefer-index=false --tag ${image.tag} ${image.ref}`;

    const current = await readTagDigest(image.tag);

    if (current !== image.digest) {
      throw new Error(`${image.tag} names ${String(current)} after tagging, not ${image.digest}`);
    }

    console.log(`tagged ${image.tag} at ${image.digest}`);
  }
}

// The digest that a tag names, or null when the repository has no such tag. Any other failure
// throws, such as a tag whose image is missing in part, because it says nothing about the tag.
async function readTagDigest(tag: string): Promise<string | null> {
  const inspected =
    await $`docker buildx imagetools inspect ${tag} --format ${'{{json .Manifest}}'}`
      .nothrow()
      .quiet();

  if (inspected.exitCode !== 0) {
    const said = inspected.stderr.toString();

    if (said.trimEnd().endsWith(` ${tag}: not found`)) {
      return null;
    }

    throw new Error(`docker could not read ${tag}: ${said}`);
  }

  const manifest: unknown = JSON.parse(inspected.stdout.toString());
  const digest = isRecord(manifest) ? manifest['digest'] : undefined;

  if (typeof digest !== 'string') {
    throw new TypeError(`docker gave no digest for ${tag}`);
  }

  return digest;
}

if (import.meta.main) {
  await runCLI();
}
