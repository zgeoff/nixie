import type { ReadTx } from '@heynixie/kernel';
import { parseImageSize } from '../pictures/parse-image-size.ts';
import { pickEditSize } from '../pictures/pick-edit-size.ts';
import { readKeptImage } from '../state/read-kept-image.ts';
import type { Drawing, ImageProvider, ImageRow, ImageSize, ImagesScope } from '../types.ts';
import { alternatives } from './constants.ts';
import type { DrawInput, DrawRefusal } from './constants.ts';
import type { DrawIntent } from './draw-intent.ts';
import { readProfiles } from './read-profiles.ts';
import type { ProfileDeps } from './read-profiles.ts';

export type DrawPlan =
  | { readonly kind: 'refused'; readonly refusal: DrawRefusal }
  | {
      readonly kind: 'ready';
      readonly profile: string;
      readonly provider: ImageProvider;
      readonly model: string;
      readonly account: Drawing;
      readonly priceBasis: string;

      // the size the provider draws at
      readonly format?: DrawIntent['format'];
      readonly size: ImageSize;

      // null is an unknown price
      readonly dollars: number | null;

      // the picture an edit starts from
      readonly source: ImageRow | null;
      readonly references: readonly ImageRow[];

      // one of the pictures that would go counts as a photo of the user's
      readonly hasPhoto: boolean;
    };

// What a draw would send, to whom and for how much. A refusal here costs nothing.
export async function readDrawPlan(
  tx: ReadTx<ImagesScope>,
  deps: ProfileDeps,
  input: DrawInput,
): Promise<DrawPlan> {
  const named = [
    ...(input.fromImageID === undefined ? [] : [input.fromImageID]),
    ...(input.referenceImageIDs ?? []),
  ];

  const rows: ImageRow[] = [];

  for (const imageID of named) {
    const found = await readKeptImage(tx, imageID);

    if (found.kind === 'refused') {
      return found;
    }

    rows.push(found.row);
  }

  const settings = await deps.settings.read(tx);

  const profile = input.profile ?? settings.values.defaultProfile;

  const facts = new Map(Object.entries(settings.values.profiles)).get(profile);

  const listed = await readProfiles(tx, deps);

  const profiles = alternatives.parse(listed);

  if (facts === undefined) {
    return { kind: 'refused', refusal: { kind: 'no-profile', profile, profiles } };
  }

  const provider = deps.drawing.providers.find((candidate) => candidate.id === facts.provider);

  const account = await deps.drawing.resolve(tx.wired, facts);

  if (account !== null && 'message' in account) {
    return {
      kind: 'refused',
      refusal: { kind: 'not-connected', unavailable: account, profile, profiles },
    };
  }

  if (provider === undefined || account === null || account.provider !== provider.id) {
    return { kind: 'refused', refusal: { kind: 'not-connected', profile, profiles } };
  }

  const source = input.fromImageID === undefined ? null : (rows[0] ?? null);
  const references = source === null ? rows : rows.slice(1);
  const selected = listed.find((candidate) => candidate.profile === profile);

  if (
    selected === undefined ||
    (source !== null && !selected.edit) ||
    (references.length > 0 && selected.maxReferences === 0 && selected.generate)
  ) {
    return { kind: 'refused', refusal: { kind: 'takes-no-picture', profile, profiles } };
  }

  if (source === null && !selected.generate) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unsupported-input',
        profile,
        reason: 'needs a picture to edit in fromImageID',
        profiles,
      },
    };
  }

  if (references.length > selected.maxReferences) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unsupported-input',
        profile,
        reason: `takes at most ${String(selected.maxReferences)} reference pictures`,
        profiles,
      },
    };
  }

  const limit = selected.promptLimit;

  if (limit !== undefined && input.prompt.length > limit) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unsupported-input',
        profile,
        reason: `takes up to ${String(limit)} characters`,
        profiles,
      },
    };
  }

  const size = source === null ? (input.size ?? '1024x1024') : pickEditSize(source.size);
  const ratios = selected.aspectRatios ?? [];
  const requested = input.aspectRatio;

  if (
    (requested !== undefined && !ratios.includes(requested)) ||
    (input.resolution !== undefined && !Object.hasOwn(selected.resolutions ?? {}, input.resolution))
  ) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'unsupported-input',
        profile,
        reason: 'does not support that shape or resolution. Check images_profiles',
        profiles,
      },
    };
  }

  const pixels = parseImageSize(source?.size ?? size);
  const target = pixels.width / pixels.height;

  const distance = (ratio: string) => {
    const [width, height] = ratio.split(':');

    return Math.abs(Math.log(Number(width) / Number(height) / target));
  };

  const aspectRatio =
    requested ?? ratios.toSorted((left, right) => distance(left) - distance(right))[0];

  const resolution = input.resolution;

  const format =
    aspectRatio === undefined && resolution === undefined
      ? undefined
      : {
          aspectRatio: aspectRatio ?? 'auto',
          canvas: selected.canvas === true,
          ...(resolution === undefined ? {} : { resolution }),
        };

  const priceSize =
    aspectRatio === undefined
      ? size
      : pickEditSize(
          aspectRatio
            .split(':')
            .map((value) => String(Number(value) * 10))
            .join('x'),
        );

  const price =
    resolution === undefined
      ? selected.dollars[priceSize]
      : (selected.resolutions?.[resolution] ?? null);

  const quote = {
    dollars: price,
    references: references.length,
    included: selected.includedReferences ?? 0,
    extra: selected.extraReference ?? 0,
  };

  return {
    kind: 'ready',
    format,
    profile,
    provider,
    model: facts.model,
    account,
    priceBasis: JSON.stringify(quote),
    size,
    dollars: deps.drawing.quote(quote),
    source,
    references,
    hasPhoto: rows.some((row) => row.has_photo === 1),
  };
}
