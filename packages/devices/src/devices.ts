import { buildCheckToken } from './operations/build-check-token.ts';
import { buildEnrol } from './operations/build-enrol.ts';
import { buildIssueCode } from './operations/build-issue-code.ts';
import { buildIssueFirstCode } from './operations/build-issue-first-code.ts';
import { buildIssueOperatorCode } from './operations/build-issue-operator-code.ts';
import { buildListSessions } from './operations/build-list-sessions.ts';
import { buildRevoke } from './operations/build-revoke.ts';
import { buildSignOut } from './operations/build-sign-out.ts';
import { deviceProjection } from './state/device-projection.ts';
import { DEVICE_SCHEMA } from './state/device-schema.ts';
import type { Devices } from './types.ts';

// The owner's signed-in devices: enrolment codes, sessions and their tokens. The API checks each
// request's token through devices.check and keeps no session state of its own.
export function devices(): Devices {
  return {
    name: 'devices',
    schema: DEVICE_SCHEMA,
    projections: [deviceProjection],
    operations: {
      'devices.issue-code': buildIssueCode(),
      'devices.issue-first-code': buildIssueFirstCode(),
      'devices.issue-operator-code': buildIssueOperatorCode(),
      'devices.enrol': buildEnrol(),
      'devices.check': buildCheckToken(),
      'devices.list': buildListSessions(),
      'devices.revoke': buildRevoke(),
      'devices.sign-out': buildSignOut(),
    },
  };
}
