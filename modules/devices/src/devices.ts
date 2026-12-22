import { defineDevicesKit } from './define-devices-kit.ts';
import { buildEnrol } from './operations/build-enrol.ts';
import { buildIssueCode } from './operations/build-issue-code.ts';
import { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import { buildListSessions } from './operations/build-list-sessions.ts';
import { buildRevoke } from './operations/build-revoke.ts';
import { buildSignOut } from './operations/build-sign-out.ts';
import { buildDeviceProjection } from './state/build-device-projection.ts';
import { readDeviceName } from './state/read-device-name.ts';
import { readTokenSession } from './state/read-token-session.ts';
import { writeSessionUse } from './state/write-session-use.ts';
import type { Devices } from './types.ts';

// The owner's signed-in devices: enrolment codes, sessions and their tokens. A transport checks each
// request's token through readTokenSession, and records a live session's use through recordUse. Both
// are ports, so neither leaves an action record, and a check alone writes nothing.
export function devices(): Devices {
  const kit = defineDevicesKit();

  return {
    readTokenSession: kit.readPort((tx, token: string) => readTokenSession(tx, token)),
    recordUse: kit.port((tx, sessionID: string) => writeSessionUse(tx, sessionID)),
    readDeviceName: kit.readPort((tx, sessionID: string) => readDeviceName(tx, sessionID)),
    feature: kit.feature({
      operations: {
        'devices.issue-code': buildIssueCode(kit),
        'devices.issue-operator-code': buildIssueOperatorCode(kit),
        'devices.enrol': buildEnrol(kit),
        'devices.list': buildListSessions(kit),
        'devices.revoke': buildRevoke(kit),
        'devices.sign-out': buildSignOut(kit),
      },
      projections: [buildDeviceProjection(kit)],
    }),
  };
}
