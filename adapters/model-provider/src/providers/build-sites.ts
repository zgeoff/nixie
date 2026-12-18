import { CREDENTIAL_STAND_IN } from '../constants.ts';

export type CredentialHeader = 'authorization' | 'x-api-key';

// The credential goes to this address alone, in the place of the stand-in that the harness sends.
export function buildSites(origin: string, header: CredentialHeader) {
  const scheme = header === 'authorization' ? { scheme: 'bearer' as const } : {};

  return {
    origins: [origin],
    methods: ['POST'],
    placement: { kind: 'stand-in', header, standIn: CREDENTIAL_STAND_IN, ...scheme },
  } as const;
}
