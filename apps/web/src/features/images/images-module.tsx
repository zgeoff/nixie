import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { IMAGE_SUBJECT_TYPE } from './constants.ts';
import { ImagesPage } from './images-page.tsx';
import { nameImageSubject } from './name-image-subject.ts';
import { readImagesSearch } from './read-images-search.ts';
import type { ImagesSearch } from './types.ts';

// The page of the images that the assistant drew or brought in. An image stays when the photo or the
// file it came from is forgotten. Each erase of an image or a file reads the images again.
export const imagesModule: WebModule<'images'> = {
  name: 'images',
  nav: [{ label: 'Images', to: '/images' }],
  needs: ['images.list', 'images.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/images',
      validateSearch: readImagesSearch,
      component: ImagesRoute,
    }),
  ],
  watches: [
    {
      eventKindPrefix: 'images.',
      operations: ['images.list', 'images.read', 'images.read-settings'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['images.', 'files.'],
      operations: ['images.list', 'images.read'],
    },
  ],
  subjects: { types: [IMAGE_SUBJECT_TYPE], name: nameImageSubject },
  forgets: (subject) => ({ operation: 'images.forget', input: { imageID: subject.id } }),
  erasingOperations: ['images.forget'],
};

function ImagesRoute(): ReactNode {
  const navigate = useNavigate();
  const search = readImagesSearch(useSearch({ strict: false }));

  return (
    <ImagesPage
      onSearch={(next: ImagesSearch) => {
        void navigate({ to: '/images', search: next });
      }}
      search={search}
    />
  );
}
