# Where a secret can go

The assistant can use a password to sign in without reading the password. It names the account and
the work to do. The secrets service checks where the value would go before opening it, then puts it
into the request or the page itself.

```mermaid
flowchart TD
    Feature[Feature] -->|Reference and intended use| Check[Secrets service checks the destination]
    Check -->|Allowed| Store[(Secret store)]
    Store -->|Ordinary value| Place[Place the value]
    Store -->|Sealed value| Open[Open for this action]
    Vault[Vault] -->|Key for the action and lock| Open
    Open --> Place
    Place --> Request[Checked request]
    Place --> Fill[Checked page and controls]
```

Each binding limits where and how nixie can use a secret. One secret can have a binding for each
[permitted use](../assistant/models.md) of an account. A sealed value needs a separate key to open
its lock. The [rules](rules.md) decide whether an action can proceed and the
[network](outside-access.md) limits where it can connect. Neither decision opens a sealed value.

## The request that carries the value

Two requests to the same site can have different rights to a credential. For example, a binding can
allow only a request to submit a form at a particular address. The service uses the same binding to
check the request and to place the value. The caller can't change the recipient after the check or
use a password meant for typing as an API credential.

The service selects one binding for the request. For example, the same OpenAI key can replace a
stand-in for a [sandboxed text request](../assistant/agent.md#where-the-providers-reply-goes) or go
in a header for a drawing. Permission to draw never gives the caller the text binding. When an
upgrade moves a credential to model accounts, the former feature loses access to its reference. The
encrypted value stays in place.

A release can change the paths and methods that an API key is used for when the hosts and the way
nixie sends the key stay the same. This covers only keys whose sites the release alone decides, such
as an image provider's. A release never changes a site that the user entered. The binding saved with
the key [doesn't change](../../decisions/0086-a-release-updates-where-a-key-goes.md), so a release
can't use the key at another host without the user's approval.

After a user stops questions about recordings, nixie can still ask the provider to delete a
temporary copy it already uploaded. That request needs the original credential and covers only that
file. Picture access on the same account never allows a deletion.

Over plain HTTP, nixie sends a credential only within the private network specified for the contact
or to an address on this machine that the deployment allows.

## When an account needs another token

After a [browser sign-in](../connections/connections.md), an outside service can give nixie a
short-lived token to prove it can use the account. When that token expires, several requests can
need a fresh one at once. They share one renewal. Giving up on one request can't cancel a renewal
that other callers still need.

A provider can replace the token that authorises the next renewal. The service stores the
replacement before using the short-lived token that arrived with it. Otherwise a restart could leave
a working account with no way to renew it. Changing the sign-in discards the result of a renewal
already under way, so a late answer can't bring the previous account back.

## What a vault lock adds

The [vault](../../guides/vault.md) keeps the means to recover a lock key with a passkey or recovery
code. The secrets service knows which key a sealed value needs without knowing how the user
recovered it. A recent tap that satisfies a rule can't substitute for the key.

The vault holds a supplied key in memory for one lock and one action. A lock can cover more than the
action needs, so the vault checks each reference a send asks to open against what the action named.
A restart loses the key even if the approval survives. Revoking the passkey takes away its copy and
prevents the vault from handing out the key under that tap.

## What the page can reveal

For a password, one binding must cover the top page, the embedded page that holds the field and the
site that receives the form. A familiar sign-in form embedded on an unrelated site doesn't qualify.
[Payment fields](payments.md) have to match the checkout the action named.

Once the browser has the value, a lost reply can't establish that the field stayed empty. The
service keeps the value available for removing it from returned text while the page might still show
it. It doesn't put a password opened with a lock key on the lasting list of values to hide. If a
site repeats it on a later page, nixie can't count on recognising it.
