import { z } from 'zod';
import { MAX_AUTO_LOCK_MINUTES, MIN_AUTO_LOCK_MINUTES } from '../constants.ts';
import type { SessionKinds } from '../session-kinds/resolve-session-kinds.ts';
import { buildStrictInput } from './build-strict-input.ts';
import { buildTextField } from './build-text-field.ts';

const clientActionID = buildTextField(
  200,
  'set clientActionID to a new ID for each action, and the same ID on a retry',
);

const sessionID = buildTextField(200, 'set sessionID to a session that devices.list returned');

const passkeyID = buildTextField(
  200,
  'set passkeyID to a passkey that devices.list-passkeys returned',
);

const minutesIssue =
  'set afterMinutes to a whole number of minutes from 1 to 1440, or null for never';

const afterMinutes = z
  .int({ error: minutesIssue })
  .min(MIN_AUTO_LOCK_MINUTES, { error: minutesIssue })
  .max(MAX_AUTO_LOCK_MINUTES, { error: minutesIssue })
  .nullable();

const deviceName = buildTextField(100, 'set deviceName to a name of 1 to 100 characters');

export const deviceInputs = {
  enrol: buildStrictInput({
    clientActionID,
    code: buildTextField(100, 'set code to the enrolment code, as typed'),
    deviceName,
  }),
  issueCode: (kinds: Pick<SessionKinds, 'byCode'>) =>
    buildStrictInput({
      clientActionID: clientActionID.describe(
        'A new ID for this request. On the same browser, reusing the ID replaces the unspent code and keeps its expiry.',
      ),
      sessionKind: buildKindField(kinds).describe(
        'The kind of device to sign in. Leave it out to sign in a browser.',
      ),
    }),
  issueOperatorCode: (kinds: Pick<SessionKinds, 'byCode'>) =>
    buildStrictInput({ sessionKind: buildKindField(kinds) }),
  rename: buildStrictInput({ sessionID, deviceName }),
  revoke: buildStrictInput({ sessionID: sessionID.describe('The device ID from devices_list.') }),
  revokePasskey: buildStrictInput({ passkeyID }),
  setAutoLock: buildStrictInput({ afterMinutes }),
  none: buildStrictInput({}),
};

function buildKindField(kinds: Pick<SessionKinds, 'byCode'>) {
  return z
    .enum(kinds.byCode, { error: `set sessionKind to one of ${kinds.byCode.join(', ')}` })
    .exactOptional();
}
