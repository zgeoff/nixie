import type { ModelPicture } from '../../types.ts';
import type { FileMarker } from './collect-file-markers.ts';
import type { RequestFiles } from './types.ts';

// The pictures that the request carries of those the markers name, each under its marker.
export function collectShownPictures(
  markers: readonly FileMarker[],
  request: RequestFiles | undefined,
): readonly ModelPicture[] {
  return markers.flatMap((marker) => {
    const read = request?.pictures.get(marker.place);

    return read?.kind === 'shown'
      ? [{ marker: marker.line, mediaType: read.mediaType, data: read.data }]
      : [];
  });
}
