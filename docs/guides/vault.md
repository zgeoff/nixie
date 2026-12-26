# Save and lock a password

Save a password on the "Vault" page so nixie can type it into a site's sign-in form. Keep the
password out of the conversation. Lock the entry if each use of the password should wait for a tap
of your passkey.

## Save an account

1. Open nixie at its [HTTPS address](connect-services.md#before-you-connect-anything) and sign in.
2. Open "Vault". Under "Add an entry", give the account a label, such as "Library".
3. In "Site", type the address where the password goes, such as `https://library.example`. Leave off
   the path. The entry covers that site, including its other pages.
4. Fill in "Username" if the account has one. Type the password in "Password".
5. Pick a group or leave "The default group" selected. Press "Add entry". The page says "The entry
   is added." Check the site and group beside the label.

To make a group first, type a name such as `books` under "Groups" and press "Add group". Rules can
cover a whole group, so check which rules apply before moving an account into it.

## Lock the entry

If you lose every passkey that opens your locked passwords and the recovery code, those passwords
stay locked for good. A backup made before you lock an entry can still open it. Change the password
on the site if someone else may have that backup.

1. Under "Locked secrets", press "Set up locks". If several passkeys appear, choose one before
   pressing the button. If nixie has no passkey yet, [add one](#add-a-passkey) first. If the section
   already shows a count of locked secrets, go to step 3.
2. Follow the passkey prompt. If "Use your passkey" appears, press it. Write down the code under
   "Your recovery code" and keep it away from this device. nixie shows it once.
3. Press "Lock" beside the account. The row says "Locked" and the button changes to "Unlock".
   Locking another entry takes no tap.

Pressing "Lock" before setup starts setup with the last passkey added. Save the recovery code that
appears beside the entry.

## Use a locked password

Ask in the conversation, for example, "Sign in to the library with my Library account." Open
"Approvals", open the sign-in card and check the site and account. Press "Sign in" and use a passkey
that opens your locked secrets. The entry stays locked.

- To read the password yourself, press "Reveal password" on "Vault" and use your passkey. Press
  "Hide password" when done. Even an unlocked entry takes a tap to reveal.
- To stop requiring a tap for each sign-in, press "Unlock" and use your passkey. The "Locked" mark
  goes away and the button changes to "Lock". Your rules still apply.

## Add a passkey

For a first passkey, open "Passkeys". Get a fresh code with `nixie enrol-code` on the host, as in
the install guide for [Compose](compose.md#install) or [Kubernetes](kubernetes.md#install). Type it
in "Code from nixie enrol-code", press "Add with the code" and follow the browser prompt.

To keep access if you lose a device, add a passkey on a second device while the first still works.

1. On "Vault", under "Locked secrets", press "Add another passkey". Use a passkey that opens your
   locks to allow the new one, then follow the prompt to create it.
2. If the page says the new passkey "opens no locked secret yet", press "Use a passkey that does"
   beside its name. Use the first passkey, then the new one. The message for that passkey goes away.

## Recover access

The host code gets a browser or passkey into nixie. The recovery code gives a passkey access to
locked secrets.

1. If the browser is locked and you lost its passkey, press "Sign out". Sign in with a fresh code
   from `nixie enrol-code`. If the browser is already open, stay signed in.
2. If you have no usable passkey, add one when nixie asks or [add a passkey](#add-a-passkey) with a
   fresh host code. "Remove them and add this one" removes every other passkey. Before confirming,
   make sure you have the recovery code.
3. Open "Vault". Under "Locked secrets", find the passkey that "opens no locked secret yet". Type
   the saved code in "Recovery code" beside that passkey and press "Use the recovery code".
4. Follow the prompt for that passkey. Its message goes away. The entries stay locked. Use the
   passkey to reveal a password or approve a sign-in.

If you lost the code but still have a passkey that opens the locks, press "Make a new recovery code"
under "Locked secrets". Use that passkey and write down the new code. It replaces the old code.
Backups made before the change still take the old code.

## Update or forget the entry

After changing a password on the site, type it in "New password" beside the entry and press "Save
changes". This changes only the saved copy. A locked entry takes a tap and stays locked.

To erase the saved password, press "Forget", read what stays and press "Forget for good". The row
says "Forgotten entry". This leaves the account on the site.
