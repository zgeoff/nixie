import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildFillInputs } from './build-fill-inputs.ts';

test('it tells the assistant which address to sign up with, and where a group’s ID comes from', () => {
  const inputs = buildFillInputs('computer.view');

  expect(z.toJSONSchema(inputs.signUp).properties).toMatchObject({
    username: {
      description:
        'The email address or the username to sign up with. Your mailbox address is the usual one.',
    },
    groupID: {
      description:
        'The ID of the group to keep the account in, as vault_list gives it. Leave it out for the default one.',
    },
  });
});
