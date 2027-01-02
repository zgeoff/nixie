import { files } from '@heynixie/files';
import { defineFeature } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { IMAGE_SUBJECT_TYPE } from './constants.ts';
import { buildDraw } from './draw/build-draw.ts';
import { readProfiles } from './draw/read-profiles.ts';
import { makeStage } from './library/make-stage.ts';
import { writeKept } from './library/write-kept.ts';
import { buildChangeSettings } from './operations/build-change-settings.ts';
import { buildForget } from './operations/build-forget.ts';
import { buildImport } from './operations/build-import.ts';
import { buildList } from './operations/build-list.ts';
import { buildName } from './operations/build-name.ts';
import { buildPin } from './operations/build-pin.ts';
import { buildProfiles } from './operations/build-profiles.ts';
import { buildReadSettings } from './operations/build-read-settings.ts';
import { buildRead } from './operations/build-read.ts';
import { IMAGES_MIGRATIONS } from './schema/images-migrations.ts';
import { buildImagesSettings } from './settings/build-images-settings.ts';
import { CATALOGUES_PROJECTION } from './state/catalogues-projection.ts';
import { IMAGES_PROJECTION } from './state/images-projection.ts';
import { makeIsPhoto } from './state/make-is-photo.ts';
import type {
  ImagesOptions,
  ImagesParts,
  ImagesTables,
  KeepOptions,
  KeptPicture,
  StagedPicture,
} from './types.ts';

// Draws pictures and keeps them in one library that every thread shares. Each call builds its own kit, so
// every host installs a fresh images feature.
export function createImages(options: ImagesOptions) {
  invariant(
    Object.hasOwn(options.defaults.profiles, options.defaults.defaultProfile),
    'the default profile is one of the profiles',
  );

  const settings = buildImagesSettings(options.defaults);

  const kit = defineFeature<ImagesTables>()({
    name: 'images',

    // A setting and a connection hold no words of the user, and a forget would leave a key behind.
    subjects: {
      image: { shortIDPrefix: 'img', forget: 'plain' },
      settings: { shortIDPrefix: 'ims', forget: 'never' },
      connection: { shortIDPrefix: 'imc', forget: 'never' },
    },
    migrations: [...settings.migrations, ...IMAGES_MIGRATIONS],
    uses: {
      files: files.use(),
    },
  });

  const isPhoto = makeIsPhoto(kit, kit.uses.files, options);

  const parts: ImagesParts = {
    options,
    files: kit.uses.files,
    isPhoto,
  };

  const profiles = { settings, drawing: options.drawing };

  const feature = kit.feature({
    about: 'draw and edit pictures, and configure the service that draws them.',
    operations: {
      'images.draw': kit.operation(buildDraw(parts, profiles)),
      'images.import': kit.operation(buildImport(parts)),
      'images.list': kit.operation(buildList(options)),
      'images.read': kit.operation(buildRead(options)),
      'images.name': kit.operation(buildName()),
      'images.pin': kit.operation(buildPin('pin')),
      'images.unpin': kit.operation(buildPin('unpin')),
      'images.forget': kit.operation(buildForget(options)),
      'images.profiles': kit.operation(buildProfiles(profiles)),
      'images.read-settings': kit.operation(buildReadSettings(profiles)),
      'images.change-settings': kit.operation(buildChangeSettings(profiles)),
    },
    projections: [
      kit.projection(settings.projection),
      kit.projection(IMAGES_PROJECTION),
      kit.projection(CATALOGUES_PROJECTION),
    ],
  });

  const save = kit.port(
    (
      tx,
      staged: Extract<StagedPicture, { kind: 'staged' }>,
      keep: KeepOptions,
    ): Promise<KeptPicture> => writeKept(kit.uses.files, tx, staged, keep),
  );

  const readLegacy = kit.readPort((tx) =>
    tx.db
      .selectFrom('images_keys as k')
      .leftJoin('images_catalogues as c', 'c.provider', 'k.provider')
      .select([
        'k.provider',
        'k.subject_id as subjectID',
        'k.ref',
        'c.connected_event as eventID',
        'c.models',
      ])
      .execute(),
  );

  const bindLegacy = kit.port(
    async (
      tx,
      bindings: ReadonlyMap<string, { provider: string; connectionID: string | null }>,
    ) => {
      const current = await settings.read(tx);

      const updated = Object.fromEntries(
        Object.entries(current.values.profiles).map(([name, profile]) => {
          const bound = bindings.get(profile.provider);

          if (bound === undefined || profile.connectionID !== undefined) {
            return [name, profile];
          }

          return [
            name,
            {
              ...profile,
              provider: bound.provider,
              ...(bound.connectionID === null ? {} : { connectionID: bound.connectionID }),
            },
          ];
        }),
      );

      const changed = await settings.change(tx, { profiles: updated });

      invariant(changed.kind !== 'invalid', 'Could not bind picture profiles.');
    },
  );

  return {
    feature,
    readLegacy,
    readSelections: kit.readPort((tx) => readProfiles(tx, profiles)),
    bindLegacy,

    // For another feature that keeps a picture here, such as a wall screen's preview. stage runs in its
    // prepare, and save in the apply that follows.
    library: {
      subjectType: IMAGE_SUBJECT_TYPE,
      stage: makeStage(kit.uses.files),
      save,
      isPhoto,
    },
  };
}
