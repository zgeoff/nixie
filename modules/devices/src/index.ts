export { SESSION_SUBJECT_TYPE } from './constants.ts';
export { createDevices } from './create-devices.ts';
export { endRestoredSessions } from './end-restored-sessions.ts';
export { digestFixedToken } from './secrets/digest-fixed-token.ts';

export type {
  DeviceOperations,
  DevicesOptions,
  DevicesService,
  FixedToken,
  PasskeyHooks,
  SessionEnd,
  SessionKind,
  TapLevel,
  TapPurpose,
  TapRefusal,
} from './types.ts';
