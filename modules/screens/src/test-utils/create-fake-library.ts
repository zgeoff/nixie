import { field } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import type { PictureLibrary } from '../types.ts';

interface SavedPicture {
  readonly hasPhoto: boolean;
  readonly copies: readonly SubjectRef[];
}

export interface FakeLibrary extends PictureLibrary {
  // each picture that was saved there, in order
  readonly saved: SavedPicture[];

  // Whether it calls a picture a photo.
  areAllPhotos: boolean;
}

const subjectType = 'images.image';

// The images library, as far as a screen uses it. It keeps no picture.
export function createFakeLibrary(): FakeLibrary {
  const saved: SavedPicture[] = [];

  const writeSaved: PictureLibrary['save'] = (_wired, staged, options) => {
    saved.push(options);

    const imageID = field.id(subjectType).parse(`image-${String(saved.length)}`);

    return Promise.resolve({ imageID, fileID: staged.staged });
  };

  const library: FakeLibrary = {
    subjectType,
    saved,
    areAllPhotos: true,
    stage: (bytes) =>
      Promise.resolve({
        kind: 'staged',
        staged: `staged-${String(bytes.byteLength)}`,
        size: { width: 1, height: 1 },
      }),
    save: writeSaved,
    isPhoto: () => Promise.resolve(library.areAllPhotos),
    readLineage: (_wired, fileID) => Promise.resolve([{ type: subjectType, id: `with-${fileID}` }]),
  };

  return library;
}
