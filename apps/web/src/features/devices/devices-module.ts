import type { WebModule } from '../../system/modules/types.ts';
import { nameSessionSubject } from './name-session-subject.ts';

// The browsers signed in to nixie, which a card and an activity row name.
export const devicesModule: WebModule<'devices'> = {
  name: 'devices',
  watches: [{ eventKindPrefix: 'devices.', operations: ['devices.list'] }],
  subjects: { types: ['devices.session'], name: nameSessionSubject },
};
