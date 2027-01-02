# Set up the sandbox host

nixie calls the model from a small virtual machine, apart from nixie itself. The code that the model
writes and the assistant's computer run in machines like it. They all run on a sandbox host, which
is a Linux server with [impz](https://github.com/zgeoff/impz) on it. Until nixie has one, its pages
open but the assistant never answers. To learn how nixie uses the host, read
[Sandboxes](../architecture/platform/sandboxes.md).

## Prepare the server

1. Pick an x86-64 server with `/dev/kvm`. In a virtual machine, turn on nested virtualization.
2. Install impz, as [its README](https://github.com/zgeoff/impz#install) says. Use the version of
   `@impz/client` in the [`package.json`](../../package.json) of your nixie release. nixie refuses a
   host of another major version. On another release candidate of the same version, nixie can look
   ready and still fail to make its machines.
3. Give the sandbox host an address that nixie can reach. impz listens only on its own machine until
   you put it on a private network or
   [give it HTTPS](https://github.com/zgeoff/impz/blob/v9.0.0-rc.16/docs/guides/https.md).

## Get a token

nixie makes, wakes and removes its machines on the host, and adds the images that its release names.
It can do all of that with the host's root token. Find the token on the host at
`/var/lib/imp/token`.

With the root token, nixie can also reach every other machine on that host. When the host runs
anything else, make a narrower token, as
[impz's token guide](https://github.com/zgeoff/impz/blob/v9.0.0-rc.16/docs/guides/tokens.md) says.
nixie names each of its machines `nixie-sbx-` and an ID.

## Connect nixie

1. Save the token. For Compose, put it in `secrets/impd-token`. For Kubernetes, put it in the Pulumi
   secret `sandboxToken`.
2. Set the host's address, and the path that nixie reads the token from:

   ```yaml
   impd_url: https://<sandbox_host>
   impd_token_path: /run/secrets/impd-token
   ```

   On Kubernetes, put `impd_url` in `settings`. The token's path is set for you.

3. Start nixie again, as [Change a setting or a secret](compose.md#change-a-setting-or-a-secret) or
   the [Kubernetes guide](kubernetes.md#install) says.
4. Open "Health" in nixie. Expect: nothing about the sandbox host under "Not ready".
5. [Connect a model](models.md), and send a message. Expect: an answer. The first one takes longer,
   because the host fetches the images.
