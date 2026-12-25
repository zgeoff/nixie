const placeholderDigest = `sha256:${'0'.repeat(64)}`;
const imageLinePattern = /^(?<indent>\s+image: )(?<image>\S+)$/gmu;
const pinnedPattern = /^\S+@sha256:[\da-f]{64}$/u;

export interface RecipeImages {
  // Each by its digest, such as <repository>:<version>@sha256:<digest>.
  readonly nixie: string;
  readonly backup: string;
}

// The recipe with each placeholder replaced by the release's image. A recipe that names any other
// image, or an image with no digest, throws, because a deployment would then run what nobody tested.
export function pinRecipe(text: string, images: RecipeImages): string {
  const refs = new Map([
    [`ghcr.io/zgeoff/nixie:0.0.0@${placeholderDigest}`, images.nixie],
    [`ghcr.io/zgeoff/nixie-backup:0.0.0@${placeholderDigest}`, images.backup],
  ]);

  for (const ref of refs.values()) {
    if (!pinnedPattern.test(ref) || ref.endsWith(placeholderDigest)) {
      throw new Error(`${ref} names no image by its digest`);
    }
  }

  return text.replaceAll(imageLinePattern, (_line, indent: string, image: string) => {
    const ref = refs.get(image);

    if (ref === undefined) {
      throw new Error(`the recipe names ${image}, which is no image of the release`);
    }

    return `${indent}${ref}`;
  });
}
