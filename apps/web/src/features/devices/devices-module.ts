import type { WebModule } from '../../system/modules/types.ts';
import { nameSessionSubject } from './name-session-subject.ts';

export const devicesModule: WebModule = {
  name: 'devices',
  subjects: { types: ['devices.session'], name: nameSessionSubject },
};
