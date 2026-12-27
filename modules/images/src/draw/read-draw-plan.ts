import type { ReadTx } from '@heynixie/kernel';
import { pickEditSize } from '../pictures/pick-edit-size.ts';
import { readKeptImage } from '../state/read-kept-image.ts';
import type { ImageProvider, ImageRow, ImageSize, ImagesScope } from '../types.ts';
import { alternatives } from './constants.ts';
import type { DrawInput, DrawRefusal } from './constants.ts';
import { readProfiles } from './read-profiles.ts';
import type { ProfileDeps } from './read-profiles.ts';

export type DrawPlan =
  | { readonly kind: 'refused'; readonly refusal: DrawRefusal }
  | {
      readonly kind: 'ready';
      readonly profile: string;
      readonly provider: ImageProvider;
      readonly model: string;
      readonly keyRef: string;

      // the size the provider draws at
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

  const provider = deps.providers.find((candidate) => candidate.id === facts.provider);

  const key = await tx.db
    .selectFrom('images_keys')
    .select('ref')
    .where('provider', '=', facts.provider)
    .executeTakeFirst();

  if (provider === undefined || key === undefined) {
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

  const limit = provider.models?.find((candidate) => candidate.model === facts.model)?.promptLimit;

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
  const price = facts.dollars[size];

  return {
    kind: 'ready',
    profile,
    provider,
    model: facts.model,
    keyRef: key.ref,
    size,
    dollars: price === null ? null : price + references.length * (selected.extraReference ?? 0),
    source,
    references,
    hasPhoto: rows.some((row) => row.has_photo === 1),
  };
}
