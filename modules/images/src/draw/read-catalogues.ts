import type { ReadTx } from '@heynixie/kernel';
import type { ImageProvider, ImagesScope } from '../types.ts';
import { imageModel } from './constants.ts';

export async function readCatalogues(tx: ReadTx<ImagesScope>, providers: readonly ImageProvider[]) {
  const rows = await tx.db.selectFrom('images_catalogues').selectAll().execute();

  return new Map(
    providers.map((provider) => {
      const row = rows.find((item) => item.provider === provider.id);

      if (row !== undefined && row.models !== null) {
        const saved: unknown = JSON.parse(row.models);
        const parsed = imageModel.array().safeParse(saved);

        if (parsed.success) {
          return [provider.id, parsed.data] as const;
        }
      }

      const bundled = provider.models?.flatMap((candidate) => {
        const parsed = imageModel.safeParse(candidate);

        return parsed.success ? [parsed.data] : [];
      });

      return [provider.id, bundled] as const;
    }),
  );
}
