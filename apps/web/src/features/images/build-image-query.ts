import { queryOptions } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { parseForgottenImage } from './parse-forgotten-image.ts';
import type { ForgottenImage } from './parse-forgotten-image.ts';
import type { ShownImage } from './types.ts';

type ReadImage = { readonly kind: 'kept'; readonly image: ShownImage } | ForgottenImage;

// A read of one image. A forgotten one is an answer and no failure, so it takes the place of the
// image that the page had read before.
export function buildImageQuery(nixie: NixieClient, imageID: string) {
  return queryOptions({
    queryKey: [...buildOperationKey('images.read'), 'or-forgotten', imageID],
    queryFn: async (): Promise<ReadImage> => {
      try {
        return { kind: 'kept', image: await runRead(nixie, 'images.read', { imageID }) };
      } catch (error) {
        const forgotten = parseForgottenImage(error);

        if (forgotten === null) {
          throw error;
        }

        return forgotten;
      }
    },

    // The image can be forgotten while no page shows it, so its name and prompt never wait in the
    // cache for the next one.
    gcTime: 0,
  });
}
