# Save and lock a password

Save a password on "Vault" so nixie can sign in for you. Keep the password out of the conversation.
Lock the entry to require a passkey each time nixie uses the password.

**Keep the recovery code away from this device.** If you lose the code and every passkey that opens
the locks, the passwords stay locked for good. Reset them on their sites.

## Save an account

1. Sign in at [nixie's address](connect-services.md#before-you-connect-anything). Open "Vault".
2. To create a group, type a name such as `books` under "Groups". Press "Add group". The group
   appears in the list and in the "Group" menu. Rules can cover a whole group.
3. Under "Add an entry", give the account a label, such as "Library".
4. In the site field, type the HTTPS address of the sign-in page without the path, such as
   `https://library.example`. Include the port if it differs from 443. The host and port must match
   where nixie types the password. If the form sends the password to another site, the assistant can
   ask to add that site to the entry.
5. Fill in "Username" if the account has one. Type the password in "Password". Choose a group or
   leave the default selected. Its name appears in the "Group" menu.
6. Tick "The assistant made this account" only if it did. This affects which rules apply to password
   changes.
7. Press "Add entry". When "The entry is added." appears, check the site and group beside the label.

## Lock the entry

Use a browser and passkey that support the WebAuthn PRF extension. If nixie says the passkey can't
open locked secrets in this browser, try another browser or passkey. Whenever "Use your passkey"
appears, press it to open the browser prompt.

1. Under "Locked secrets", check for "Set up locks". If nixie lists a count of locked secrets
   instead, [recover access](#recover-access) if needed. Once a passkey opens those locks, go to
   step 4.
2. If nixie has no passkey, [add one](#add-a-passkey-with-a-code). If several appear, choose one.
   Press "Set up locks" and follow the passkey prompt.
3. Write down the code under "Your recovery code". nixie shows it once.
4. Press "Lock" beside the account. The row says "Locked" and the button changes to "Unlock".

Backups made before locking can still open the password. If someone else has a copy, change the
password on the site and [update the entry](#update-the-entry).

## Sign in with a locked password

1. Ask in the conversation, for example, "Sign in to the library with my Library account."
2. Open the sign-in card in "Approvals". Check the site and account.
3. Press "Sign in". If the card is under "Waiting for a tap", press "Tap and resume" instead.
4. Use a passkey that opens the locks. nixie submits the form. The site can still ask for another
   step, such as a code. The entry stays locked.

## Reveal or unlock a password

To read a password once, leave the lock in place.

1. On "Vault", press "Reveal password".
2. Use your passkey even if the entry is unlocked. For a locked entry, choose one that opens the
   locks.
3. The password appears beside the account. Press "Hide password" when done.

To let nixie use the password without a tap whenever your rules allow it, unlock the entry.

1. Press "Unlock" beside the account.
2. Use a passkey that opens the locks. The "Locked" mark disappears and the button changes to
   "Lock".

## Add a passkey with a code

A code from the host lets you sign in or add a passkey. Only the recovery code or a passkey that
opens the locks can give another passkey access to locked passwords.

1. Get a fresh code with `nixie enrol-code` on the host. Follow the command for
   [Compose](compose.md#install) or [Kubernetes](kubernetes.md#install).
2. On "Passkeys", enter it in "Code from nixie enrol-code". Press "Add with the code".
3. Follow the browser prompt. If nixie requires removal of other passkeys, check the
   [recovery steps](#recover-access) before confirming. The new passkey appears on "Passkeys".

## Add a second device

1. On the second device, sign in at the same nixie address. If this browser can't use a passkey that
   opens the locks, [add a passkey with a code](#add-a-passkey-with-a-code) and follow steps 3 and 4
   of [Recover access](#recover-access).
2. Otherwise, under "Locked secrets" on "Vault", press "Add another passkey". Use a passkey that
   opens the locks to allow the new one. Follow the prompt to create it.
3. If the new passkey "opens no locked secret yet", press "Use a passkey that does". Use the passkey
   that allowed it, then the new one.
4. [Reveal a password](#reveal-or-unlock-a-password) from a locked entry with the new passkey to
   check access.

## Recover access

1. If the browser is locked and you lost its passkey, press "Sign out". If nixie warns about
   messages it may never have received, continue only if you accept losing them. To delete those
   messages, press "Sign out and remove it" or "Sign out and remove them". To sign back in, enter a
   [fresh host code](#add-a-passkey-with-a-code) in "Enrolment code". Fill in "Device name" and
   press "Enrol".
2. If you need a passkey, press "Add a passkey" when offered or
   [add one with a code](#add-a-passkey-with-a-code). Check that you have the recovery code before
   replacing passkeys. If "Remove my other passkeys" is ticked, "Remove them and add this one"
   revokes all the others. To keep them, clear the box. If you can't clear it, press "Not now" to
   cancel.
3. On "Vault", under "Locked secrets", find the passkey that "opens no locked secret yet". Type the
   saved recovery code in "Recovery code" beside that passkey.
4. Press "Use the recovery code". Follow the prompt for that passkey. Its message disappears. The
   entries stay locked.

### Replace a lost recovery code

You need a passkey that still opens the locks. Without one, nixie can't replace a lost code.

1. Under "Locked secrets", press "Make a new recovery code".
2. Use a passkey that opens the locks. Write down the new code. It replaces the previous code. The
   previous code still works with
   [backups that retain its keys](../runbooks/backup-and-restore.md#restore).

## Update the entry

1. In "Entries", search by label, site, username or group. Press "Edit" beside the account.
2. After changing the password on the site, type it in "New password".
3. Press "Save changes". For a locked entry, use a passkey that opens the locks. The field clears.
   Only the saved copy changes. The entry keeps its lock.

## Forget the entry

When you forget an entry, you erase its label, username, password and sites. nixie signs its browser
out of the sites but leaves the account there. Saved pages from failed attempts expire separately.
[Older backups](../runbooks/backup-and-restore.md#after-a-forget) can still hold the password.

1. Press "Edit" beside the account.
2. Press "Forget". Read what stays.
3. Press "Forget for good". For a locked entry, confirm with a passkey. nixie replaces the label
   with "Forgotten entry". Clear the search if the old label no longer matches.
