import type { StandInField } from './build-typed-field.ts';

// A field that takes one part of a shed pass, which goes where the approved action says.
export function buildPassField(control: string, part: string | undefined): StandInField {
  return {
    control,
    ref: 'pass',
    value: '{"serial":"4000001234567899","pin":"4821","until":"12/29"}',
    origins: null,
    parts: {
      serial: { hide: 'as-text' },
      pin: { hide: 'as-lone-digits' },
      until: { hide: 'never' },
    },
    part,
  };
}
