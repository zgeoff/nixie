import type { HostCommands } from '@heynixie/local-server';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { toDevicesAnswer } from './to-devices-answer.ts';

type DevicesCommands = Required<
  Pick<HostCommands, 'listSessions' | 'renameSession' | 'listPasskeys' | 'revokePasskey'>
>;

// The host's commands for browsers and passkeys. Each acts as the host, so the rules judge it.
export function openDevicesCommands(
  hostCommands: Pick<NixieHost['hostCommands'], 'act'>,
): DevicesCommands {
  return {
    listSessions: async () => {
      const listed = await hostCommands.act('devices.list', {});

      return toDevicesAnswer(listed);
    },
    renameSession: async (sessionID, deviceName) => {
      const renamed = await hostCommands.act('devices.rename', { sessionID, deviceName });

      return toDevicesAnswer(renamed);
    },
    listPasskeys: async () => {
      const listed = await hostCommands.act('devices.list-passkeys', {});

      return toDevicesAnswer(listed);
    },
    revokePasskey: async (passkeyID) => {
      const revoked = await hostCommands.act('devices.revoke-passkey', { passkeyID });

      return toDevicesAnswer(revoked);
    },
  };
}
