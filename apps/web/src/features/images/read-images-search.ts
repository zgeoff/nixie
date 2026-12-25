import type { ImagesSearch } from './types.ts';

// What the address bar asks for. A value the page doesn't know counts as left out.
export function readImagesSearch(search: Record<string, unknown>): ImagesSearch {
  const all = search['all'];
  const image = search['image'];

  return {
    ...(all === true || all === 'true' ? { all: true as const } : {}),
    ...(typeof image === 'string' && image !== '' ? { image } : {}),
  };
}
