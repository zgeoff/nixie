# Lock a vault entry

Lock an entry in the vault so that nixie reads its secret only after you tap a passkey. A rule, a
bug or a tricked assistant then reads nothing from that entry. The
[vault](../architecture/connectors/vault.md#locked-entries) doc covers how a lock works.

## Before you start

- The vault is on in your deployment config, and the entry shows on the Vault page.
- You have a passkey on the Passkeys page whose authenticator supports the WebAuthn PRF extension. A
  passkey that returns no PRF output can never open a locked entry.
- You have somewhere outside your passkey manager to keep a recovery code, such as paper.

## Lock the first entry

The first lock in a vault makes the vault's lock key, so it asks for one tap and shows a recovery
code. The page shows the code only once.

1. On the Vault page, click **Lock** on the entry.
2. Tap your passkey at the browser's prompt.

   Expect: the page shows a recovery code in groups of 4 characters.

3. Write the recovery code down, and keep it outside your passkey manager.
4. Click **I saved the recovery code**.

Expect: the entry shows **Locked** and an **Unlock** button.

When the page says that the vault did not answer, it shows no recovery code. Click **Lock** again.
If the entry then locks and no recovery code shows,
[make a new recovery code](#make-a-new-recovery-code).

## Lock another entry

Click **Lock** on the entry. A lock asks for no tap, because it only takes access away from nixie.

Expect: the entry shows **Locked**.

## Open a locked entry

**Reveal password**, **Unlock** and a new password on a locked entry each ask for a tap. So does an
approval of a sign-in, a password rotation or a payment that uses the entry.

A tap from a passkey that holds no copy of the vault lock key opens nothing. The page then lists the
passkeys that hold a copy, and offers to set up the one you tapped:

- To set it up with a passkey that holds a copy, click **Set up with 2 taps**. Tap the passkey that
  holds a copy first, then the passkey to set up.
- To set it up when no such passkey is at hand, type your recovery code and click **Set up with the
  recovery code**. Then tap the passkey to set up.

## Add a passkey that opens locked entries

Once the vault has a lock key, add a passkey with a passkey that holds a copy of that key. nixie
then gives the new passkey its own copy in the same steps, except in the cases that follow the
steps. The list on the Passkeys page shows whether the new passkey got one. When it got none, the
page says so, and you set the passkey up there.

A passkey that holds a copy opens each entry that you locked after the vault had its lock key. An
entry that you locked before then still opens only with the passkeys it was locked for. Open it once
with one of those passkeys that holds a copy of the vault lock key. After that, every passkey that
holds a copy opens it.

1. On the Passkeys page, leave the code field empty and click **Add with a passkey**.
2. Tap a passkey that holds a copy of the vault lock key.
3. Make the new passkey at the browser's prompt.
4. If the browser asks for the new passkey once more, tap it.

Expect: the list shows the new passkey with **Holds a copy of the vault lock key**, and the page
shows no message about a copy.

The new passkey is added without a copy when you add it with a code from `nixie passkey-code`, when
the passkey you tapped in step 2 holds no copy, when you cancel the tap in step 4, or when nixie
could not store the copy. The page then says that the new passkey cannot open a locked entry yet.
When the page could not load the list of passkeys, it says that it could not check for a copy. In
both cases, set the new passkey up there:

- To set it up with a passkey that holds a copy, click **Set up with 2 taps**. Tap the passkey that
  holds a copy first, then the new passkey.
- To set it up when no such passkey is at hand, type your recovery code and click **Set up with the
  recovery code**. Then tap the new passkey.

When you have left the page, tap the new passkey on a locked entry, and set it up from the message
that [Open a locked entry](#open-a-locked-entry) describes.

## Forget a locked entry

A forget destroys the entry's secret, and nothing brings it back.

1. Click **Forget** on the entry, then **Confirm forget**.
2. Tap your passkey at the browser's prompt.

A forget of a locked entry asks for this tap even when you tapped a passkey a moment ago for
something else.

## Make a new recovery code

Make a new recovery code when you lost yours, when someone else saw it, or when a page told you it
could not show you one. The old code stops working.

1. On the Passkeys page, click **New recovery code**.
2. Tap a passkey that holds a copy of the vault lock key.
3. Write the new code down, and click **I saved the recovery code**.

## Revoke a passkey that locked entries need

nixie refuses to revoke a passkey while it alone opens a locked entry. Choose one of these, then
revoke the passkey:

- Unlock or forget each locked entry.
- To keep the entries locked, unlock each one with the old passkey and lock it again. Then set
  another passkey up to open locked entries, as [Open a locked entry](#open-a-locked-entry) says.
