import type { TurnAudience } from './types.ts';

export function pickAudienceClear(audience: TurnAudience | null | undefined) {
  if (audience === undefined || audience === null) {
    return {};
  }

  return {
    audienceMembershipIDs: [...audience.membershipIDs],
    ...(audience.membershipVersion === undefined
      ? {}
      : { membershipVersion: audience.membershipVersion }),
  };
}
