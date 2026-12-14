import type { ActionConnectors } from '../types';
import type { PhonePart } from './start-phone-part';

// The send's connector needs the provider, so the part adds it after the queue is built. Without a
// phone, the actions gain nothing.
export function addPhoneConnectors<Actions extends ActionConnectors>(
  actions: Actions,
  phone: PhonePart | null | undefined,
): Actions {
  if (phone === null || phone === undefined) {
    return actions;
  }

  return { ...actions, connectors: new Map([...actions.connectors, ...phone.connectors]) };
}
