import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { PLACE_SUBJECT_TYPE } from './constants.ts';
import { namePlaceSubject } from './name-place-subject.ts';
import { PlacesPage } from './places-page.tsx';
import { readMarkStanding } from './read-mark-standing.ts';
import { usePlaceNarrowings } from './use-place-narrowings.tsx';

export const placesModule: WebModule<'places'> = {
  name: 'places',
  nav: [{ label: 'Places', to: '/places' }],
  needs: ['places.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/places', component: PlacesPage }),
  ],
  watches: [
    { eventKindPrefix: 'places.', operations: ['places.list'] },

    // a forget erases a place with no event of its own
    { eventKindPrefix: 'events.erased', subjectPrefixes: ['places.'], operations: ['places.list'] },
  ],
  subjects: { types: [PLACE_SUBJECT_TYPE], name: namePlaceSubject },
  cardOfferCheck: { operation: 'places.mark', readStanding: readMarkStanding },
  useTimelineNotes: usePlaceNarrowings,
};
