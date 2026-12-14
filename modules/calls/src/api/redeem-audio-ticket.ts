import type { AudioDevice, AudioLink, CallsContext } from '../types';

export function redeemAudioTicket(
  calls: CallsContext,
  ticket: string,
  identityID: string,
): ((device: AudioDevice) => AudioLink | null) | null {
  const grant = calls.runtime.audioTickets.get(ticket);

  calls.runtime.audioTickets.delete(ticket);

  if (!grant || grant.identityID !== identityID || grant.expiresAtMs <= calls.clock.now()) {
    return null;
  }

  return (device) => {
    if (
      calls.sessions.get(grant.callID) !== grant.sessionID ||
      grant.expiresAtMs <= calls.clock.now()
    ) {
      return null;
    }

    return calls.speech?.attach?.(grant.sessionID, device) ?? null;
  };
}
