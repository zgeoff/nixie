import type { Worker, WorkerContext } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import { IMAGE_KINDS } from '../constants.ts';
import { imageModel } from '../draw/constants.ts';
import { readConnected } from '../draw/read-connected.ts';
import type { ImageProvider, ImagesParts, ImagesScope } from '../types.ts';

const DAY_MS = 24 * 60 * 60_000;

export function buildCatalogueWorker(parts: ImagesParts): Worker<ImagesScope> {
  const providers = parts.options.providers.filter((provider) => provider.listModels !== undefined);

  return {
    name: 'catalogues',
    everyMs: DAY_MS,
    wakesOn: { kinds: [IMAGE_KINDS.connected] },
    reaches: async (tx) => {
      const connected = await readConnected(tx, providers);

      return providers
        .filter((provider) => connected.has(provider.id))
        .map((provider) => ({ origin: `https://${provider.host}` }));
    },
    work: async (context) => {
      for (const provider of providers) {
        if (context.closing.aborted) {
          return;
        }

        await refreshCatalogue(context, parts, provider);
      }
    },
  };
}

async function refreshCatalogue(
  context: WorkerContext<ImagesScope>,
  parts: ImagesParts,
  provider: ImageProvider,
): Promise<void> {
  const connection = await context.read((tx) =>
    tx.db
      .selectFrom('images_keys')
      .leftJoin('images_catalogues', 'images_catalogues.provider', 'images_keys.provider')
      .select(['images_keys.subject_id', 'images_keys.ref', 'images_catalogues.connected_event'])
      .where('images_keys.provider', '=', provider.id)
      .executeTakeFirst(),
  );

  if (connection === undefined || provider.listModels === undefined) {
    return;
  }

  let listed: Awaited<ReturnType<NonNullable<ImageProvider['listModels']>>>;

  try {
    listed = await provider.listModels({
      network: context.network,
      signal: context.signal,
      secret: parts.keys.seal(connection.ref),
    });
  } catch (error) {
    const fields = toErrorFields(error);

    context.log(
      'images.catalogue_failed',
      {
        provider: provider.id,
        ...fields,
        ...(fields.code === 'OUTSIDE_SITES' ? { hint: 'connect the key again' } : {}),
      },
      'warn',
    );

    return;
  }

  if ('status' in listed) {
    context.log(
      'images.catalogue_failed',
      { provider: provider.id, status: listed.status },
      'warn',
    );

    return;
  }

  const result = imageModel.array().min(1).max(500).safeParse(listed);

  if (!result.success) {
    context.log('images.invalid_catalogue', { provider: provider.id }, 'warn');

    return;
  }

  const models = JSON.stringify(result.data);

  await context.write(async (tx) => {
    const current = await tx.db
      .selectFrom('images_keys')
      .select('subject_id')
      .where('provider', '=', provider.id)
      .executeTakeFirst();

    if (current?.subject_id !== connection.subject_id) {
      return;
    }

    const before = await tx.db
      .selectFrom('images_catalogues')
      .select(['models', 'connected_event'])
      .where('provider', '=', provider.id)
      .executeTakeFirst();

    if (
      (before?.connected_event ?? null) !== connection.connected_event ||
      before?.models === models
    ) {
      return;
    }

    await tx.append({
      kind: IMAGE_KINDS.catalogue,
      subject: { type: 'images.connection', id: connection.subject_id },
      clear: { provider: provider.id, models },
    });
  });
}
