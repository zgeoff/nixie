import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { buildUnpricedProfiles } from './build-unpriced-profiles.ts';
import { IMAGE_SUBJECT_TYPE } from './constants.ts';
import { DrawingSettingsPage } from './drawing-settings-page.tsx';
import { ImagesPage } from './images-page.tsx';
import { nameImageSubject } from './name-image-subject.ts';
import { readImagesSearch } from './read-images-search.ts';
import type { ImagesSearch } from './types.ts';

// The page of the images that the assistant drew or brought in. An image stays when the photo or the
// file it came from is forgotten.
export const imagesModule: WebModule<'images'> = {
  name: 'images',
  accountUse: {
    event: 'images.settings-changed',
    purpose: 'pictures',
    read: 'images.read-settings',
    change: 'images.change-settings',
    needsName: true,
    choose: async (choice, read) => {
      const current = await read('images.read-settings', {});

      if (Object.hasOwn(current.profiles, choice.name)) {
        throw new Error('Choose a different profile name in Drawing settings.');
      }

      const profile = {
        provider: choice.provider,
        model: choice.model,
        connectionID: choice.connectionID,
      };

      return {
        operation: 'images.change-settings',
        input: { profiles: { ...buildUnpricedProfiles(current.profiles), [choice.name]: profile } },
      };
    },
  },
  nav: [{ label: 'Images', to: '/images' }],
  settings: { label: 'Drawing settings', to: '/drawing-settings' },
  needs: ['images.list', 'images.read'],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/images',
      validateSearch: readImagesSearch,
      component: ImagesRoute,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/drawing-settings',
      component: DrawingSettingsPage,
    }),
  ],
  watches: [
    {
      eventKindPrefix: 'images.',
      operations: ['images.list', 'images.read', 'images.read-settings'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: [IMAGE_SUBJECT_TYPE],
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
