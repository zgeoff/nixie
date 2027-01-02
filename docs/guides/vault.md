# Save and lock a password

Save a password on "Vault" so nixie can sign in for you. Keep the password out of the conversation.
Lock the entry to require a passkey each time nixie uses the password.

**Keep the recovery code away from this device.** If you lose the code and every passkey that opens
the locks, the passwords stay locked for good. Reset them on their sites.

## Save an account

1. Sign in at [nixie's address](connect-services.md#before-you-connect-anything). Open "Vault".
2. To create a group, press "Add a group" under "Groups". Enter a name such as `books` and press
   "Add group". Rules can cover a whole group.
3. Press "Add an item". Leave "Account" selected if you have a choice. Give the account a label,
   such as "Library".
4. In the site field, type the HTTPS address of the sign-in page without the path, such as
   `https://library.example`. Include the port if it differs from 443. The host and port must match
   where nixie types the password. If the form sends the password to another site, the assistant can
   ask to add that site to the entry.
5. Fill in "Username" if the account has one. Type the password in "Password". Choose a group or
   leave the default selected. Its name appears in the "Group" menu.
6. Tick "The assistant made this account" only if it did. This affects which rules apply to password
   changes.
7. Press "Add entry". Once nixie adds the account, read any warning and press "Close". Check the
   site and group beside the label.

Switching between "Account" and "Card" keeps your unsaved work. Closing the dialog discards it.

To change the default group, open the three dots beside another group and choose "Make default". To
remove an empty group, choose "Remove" there and confirm with "Remove group". Forgotten entries
still count. You can’t remove the default group.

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
4. Press "Lock" beside the account. Look for "Locked" and the "Unlock" button.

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
2. Under "Locked secrets" in Vault, follow "Manage passkeys". On "Passkeys", press "Add a passkey".
   If the dialog shows "Code from nixie enrol-code", enter the code. Press "Add a passkey" in the
   dialog.
3. Follow the browser prompt. If nixie requires removal of other passkeys, check the
   [recovery steps](#recover-access) before confirming.
4. If "Passkey added" says that the passkey "opens no locked secret yet", give it access there. Use
   the recovery code or a passkey that opens the locks. To do this under "Locked secrets" in Vault
   instead, press "Later".

If your installation has no "Passkeys" page, press "Add a passkey" under "Locked secrets" for your
first passkey. Enter the code if prompted.

## Add a second device

1. On the second device, sign in at the same nixie address. If this browser can't use a passkey that
   opens the locks, [add a passkey with a code](#add-a-passkey-with-a-code) and follow steps 3 and 4
   of [Recover access](#recover-access).
2. Otherwise, under "Locked secrets" in Vault, press "Add a passkey for Vault". Leave the code blank
   and press "Add with a passkey". Use a passkey that opens the locks, then follow the prompt to
   create the new one. If your browser supports it, the new passkey gets access at the same time.
3. If the new passkey "opens no locked secret yet", press "Use a passkey that does". Use the passkey
   that allowed it, then the new one.
4. [Reveal a password](#reveal-or-unlock-a-password) from a locked entry with the new passkey to
   check access.

## Recover access

1. If the browser is locked and you lost its passkey, press "Sign out", then "Sign out now". If
   nixie warns about messages it may never have received, continue only if you accept losing them.
   In that case, press "Sign out and remove it" or "Sign out and remove them" instead. To sign back
   in, enter a [fresh host code](#add-a-passkey-with-a-code) in "Enrolment code". Fill in "Device
   name" and press "Enrol".
2. If you need a passkey, press "Add a passkey" when offered or
   [add one with a code](#add-a-passkey-with-a-code). Check that you have the recovery code before
   replacing passkeys. If "Remove my other passkeys" is ticked, "Remove them and add this one"
   revokes all the others. To keep them, clear the box. If you can't clear it, press "Not now" to
   cancel.
3. In "Passkey added", or under "Locked secrets" in Vault, find the passkey that "opens no locked
   secret yet". Type the saved recovery code in "Recovery code" below it.
4. Press "Use the recovery code". Follow the prompt for that passkey. Its message disappears. The
   entries stay locked.

### Replace a lost recovery code

You need a passkey that still opens the locks. Without one, nixie can't replace a lost code.

1. Under "Locked secrets", press "Make a new recovery code".
2. Use a passkey that opens the locks. Write down the new code. It replaces the previous code. The
   previous code still works with
   [backups that retain its keys](../runbooks/backup-and-restore.md#restore).

## Update the entry

1. In "Entries", search by label, site, username or group. Open the three dots beside the account
   and choose "Edit".
2. After changing the password on the site, type it in "New password".
3. Press "Save changes". For a locked entry, use a passkey that opens the locks. The dialog closes.
   Only the saved copy changes. The entry keeps its lock.

## Forget the entry

When you forget an entry, you erase its label, username, password and sites. nixie signs its browser
out of the sites but leaves the account there. Saved pages from failed attempts expire separately.
[Older backups](../runbooks/backup-and-restore.md#after-a-forget) can still hold the password.

1. Open the three dots beside the account.
2. Choose "Forget". Read what stays. Press "Keep" to cancel.
3. Press "Forget for good". For a locked entry, confirm with a passkey. Look for "Forgotten entry".
   Clear the search if the old label no longer matches.
