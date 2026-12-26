import { expect, test } from 'bun:test';
import { buildPageField } from '../test-utils/build-page-field.ts';
import { startEntryHost } from '../test-utils/start-entry-host.ts';

// A nixie that gets the mail of nixie@post.example, on a page that doesn't take the password.
async function setupTest() {
  const host = await startEntryHost({
    vault: {
      readGetsMail: (_wired, username) => Promise.resolve(username === 'nixie@post.example'),
    },
  });

  host.pages.show({
    viewID: 'vue_1',
    fields: [buildPageField({ control: 'E2', role: 'password' })],
    landing: { hasMoved: false },
  });

  return host;
}

test('it says to reset the password by mail for an account of the assistant whose mail arrives', async () => {
  const ctx = await setupTest();

  const entryID = await ctx.addPassword({
    username: 'nixie@post.example',
    isAssistantOwned: true,
  });

  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      status: 'stayed',
      message:
        "The page stayed after the submit, so the site did not take the password. This is your own account, so reset the password: wait for the site's mail with triggers_set, ask the site for the reset, read the mail with mail_read once it arrives, open its link, then use vault_change_password on that page.",
    },
  });
});

test.each([
  ['of the assistant whose mail goes elsewhere', 'moss@post.example', true],
  ['of yours', 'nixie@post.example', false],
])('it says to ask you for an account %s', async (_kind, username, isAssistantOwned) => {
  const ctx = await setupTest();
  const entryID = await ctx.addPassword({ username, isAssistantOwned });
  const result = await ctx.you.act('vault.sign-in', { viewID: 'vue_1', entryID, submit: 'E9' });

  expect(result).toMatchObject({
    kind: 'done',
    value: {
      message:
        'The page stayed after the submit, so the site did not take the password. Ask marlow to fix the password in the vault, and do not guess another one.',
    },
  });
});
