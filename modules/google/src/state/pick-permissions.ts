import { PERMISSION_SCOPES } from '../constants.ts';
import type { Permission, PermissionState, Permissions } from '../types.ts';

// What an account may do. A narrower scope can pass the check of a wider one, so a permission that you
// left out stays out until you sign in again.
export function pickPermissions(
  scopes: readonly string[],
  checked: Permissions | null,
): Permissions {
  const pick = (permission: Permission): PermissionState =>
    scopes.includes(PERMISSION_SCOPES[permission])
      ? (checked?.[permission] ?? 'granted')
      : 'left-out';

  return {
    gmail: pick('gmail'),
    calendar: pick('calendar'),
    'calendar-list': pick('calendar-list'),
    drive: pick('drive'),
  };
}
