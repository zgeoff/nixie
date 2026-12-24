# Run nixie with Compose

Run nixie and its backups on one host with Docker Compose, from the images of a release. You need
Docker Engine 28 or later with the Compose plugin, and a local disk, because nixie refuses a store
on a network filesystem. nixie runs its assistant only once you connect a sandbox host. To run nixie
on a cluster, follow [Run nixie on Kubernetes](kubernetes.md).

After you unpack the recipe, run every command from its folder, which holds `compose.yaml`.

## Install

1. Unpack the release's recipe:

   ```bash
   curl -fsSL https://github.com/zgeoff/nixie/releases/latest/download/nixie-compose.tar.gz | tar -xz
   cd nixie
   ```

2. Make the root key, which opens everything nixie keeps:

   ```bash
   (umask 077 && openssl rand 32 > secrets/nixie-root-key)
   ```

   Copy it somewhere safe, apart from this host and from your backups. Without it, nobody can open
   the store or a backup.

3. In `config.yaml`, set `origin` to the address your browser opens. Keep the default to open nixie
   on this host alone. To open it from another machine, put a proxy that ends HTTPS in front, as
   [Put a proxy in front](#put-a-proxy-in-front) says.
4. To let the assistant run, set `impd_url` and `impd_token_path` in `config.yaml`, and put the
   sandbox host's token in `secrets/impd-token`. Only your own user can open that folder and
   `backup.env`. Keep it so, because both hold secrets.
5. In `backup.env`, give the backup job its storage: two restic repositories, a password for each,
   and the variables that restic needs for them. Choose the storage as
   [Back up on a schedule](../runbooks/backup-and-restore.md#back-up-on-a-schedule) says. Keep both
   passwords beside your copy of the root key.
6. Make the store, start nixie, and print the code that signs your browser in:

   ```bash
   docker compose run --rm nixie install
   docker compose up --detach --wait
   docker compose exec nixie nixie enrol-code
   ```

   Expect: `installed /data/nixie.db`, then a code. Open the origin in your browser, and type it.

## Change a setting or a secret

1. Edit `config.yaml`, or the file in `secrets/`. Your editor lists every setting when it reads the
   schema that the file's first line names.
2. Start again with the change:

   ```bash
   docker compose up --detach --force-recreate --wait
   ```

   Expect: nixie healthy. A plain `up` misses a change inside a file. When nixie doesn't start, run
   `docker compose logs nixie`, which names the setting to fix.

To change the port or the address on this host, edit `.env`, and change `origin` with it.

## Put a proxy in front

nixie speaks plain HTTP, and needs an HTTPS origin for any address but `localhost`. Point your proxy
at `NIXIE_BIND` and `NIXIE_PORT` from `.env`, and turn these on:

- WebSocket upgrades, because every page reads live changes over one;
- HTTP/2 to the browser, because a browser opens only six HTTP/1.1 connections to an address, and
  each nixie window holds one.

nixie reads its address from `origin` alone, and trusts no forwarded header.

## Upgrade

1. Read the release notes for a setting that came or went.
2. Replace `compose.yaml` with the release's own, and start it:

   ```bash
   curl -fsSLO https://github.com/zgeoff/nixie/releases/latest/download/compose.yaml
   docker compose up --detach --wait
   ```

   Expect: nixie healthy, with your browser still signed in. An upgrade that changes the store first
   copies it to `/data/nixie.db.schema-<n>`.

To go back, stop nixie, then follow
[Go back after an upgrade](../runbooks/backup-and-restore.md#go-back-after-an-upgrade). Run each
`nixie` command there as `docker compose run --rm nixie <command>`. Take the older `compose.yaml`
from `https://github.com/zgeoff/nixie/releases/download/v<version>/compose.yaml`.

## Restore a backup

A restore replaces the store, and loses what nixie wrote since the backup. On a new host, do steps 1
to 5 of [Install](#install) first, with the root key and both passwords you kept, and leave out the
install itself.

1. Fetch the newest backup, then stop both services:

   ```bash
   docker compose run --rm backup fetch --to /restore/newest
   docker compose stop
   ```

   Expect: a log line with `"event":"backup.fetched"`.

2. Read what the restore would do. It changes nothing yet:

   ```bash
   docker compose run --rm nixie restore --from /restore/newest
   ```

   Expect: a `warning:` line for each thing you lose or that comes back, then
   `refused unconfirmed:`. On a new host, what you forgot after the backup's keys were last sent
   comes back, so forget it again.

3. When you accept every warning, restore it, and start nixie:

   ```bash
   docker compose run --rm nixie restore --from /restore/newest --yes
   docker compose up --detach --wait
   ```

   Expect: `restored /data/nixie.db from /restore/newest`.

4. Sign in again with a new code from `docker compose exec nixie nixie enrol-code`. nixie starts
   held. Press **Resume nixie** in the banner, or run `docker compose exec nixie nixie resume`.
5. Remove the fetched copy, which holds the keys beside the data:

   ```bash
   docker compose run --rm --entrypoint rm backup -r /restore/newest
   ```
