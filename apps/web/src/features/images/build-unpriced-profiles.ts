import type { InputOf } from '@heynixie/contract';
import type { ImagesSettings } from './types.ts';

type ProfilesInput = NonNullable<InputOf<'images.change-settings'>['profiles']>;

// The profiles as a change sends them. nixie keeps the saved prices itself, and ignores any it is sent.
export function buildUnpricedProfiles(profiles: ImagesSettings['profiles']): ProfilesInput {
  return Object.fromEntries(
    Object.entries(profiles).map(([name, { dollars: _saved, ...profile }]) => [name, profile]),
  );
}
