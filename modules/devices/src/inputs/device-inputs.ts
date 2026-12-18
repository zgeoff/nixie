import { buildStrictInput } from './build-strict-input.ts';
import { buildTextField } from './build-text-field.ts';

export const clientActionID = buildTextField(
  200,
  'set clientActionID to a new ID for each action, and the same ID on a retry',
);

const enrolInput = buildStrictInput({
  clientActionID,
  code: buildTextField(100, 'set code to the enrolment code, as typed'),
  deviceName: buildTextField(100, 'set deviceName to a name of 1 to 100 characters'),
});

const checkTokenInput = buildStrictInput({
  token: buildTextField(200, 'set token to the session token the request carried'),
});

const revokeInput = buildStrictInput({
  clientActionID,
  sessionID: buildTextField(200, 'set sessionID to a session that devices.list returned'),
});

const signOutInput = buildStrictInput({
  sessionID: buildTextField(200, 'set sessionID to the session that signs out'),
});

const listInput = buildStrictInput({
  sessionID: buildTextField(200, 'set sessionID to a session that an action came from').optional(),
});

const noInput = buildStrictInput({});

export const deviceInputs = {
  enrol: enrolInput,
  checkToken: checkTokenInput,
  revoke: revokeInput,
  signOut: signOutInput,
  list: listInput,
  none: noInput,
};
