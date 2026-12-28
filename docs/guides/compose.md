# Run nixie with Compose

Run nixie and its backups on one host with Docker Compose, from the images of a release. You need
Docker Engine 28 or later with the Compose plugin 2.30 or later, and a local disk, because nixie
refuses a store on a network filesystem. nixie runs its assistant only once you connect a sandbox
host. To run nixie on a cluster, follow [Run nixie on Kubernetes](kubernetes.md).

After you copy the recipe, run every command from its folder, which holds `compose.yaml`.

## Install

1. Copy the recipe from the repository, at the release that you want, into a folder of your own:

   ```bash
   git clone --depth 1 --branch v<version> https://github.com/zgeoff/nixie.git nixie-source
   cp -R nixie-source/deploy/compose nixie
   cd nixie
   chmod 700 secrets && chmod 600 backup.env
   ```

   `secrets/` and `backup.env` will hold secrets, so the last command keeps other users out.

2. In `compose.yaml`, set each `image` to the release's own, by version and digest. The release
   notes list both. `setup` and `nixie` take the `nixie` image, and `backup` takes `nixie-backup`.
3. Make the root key that nixie needs to open the store.

   ```bash
   (umask 077 && openssl rand 32 > secrets/nixie-root-key)
   ```

   Copy it somewhere safe, apart from this host and from your backups. Without it, nobody can open
   the store or a backup.

4. In `config.yaml`, set `origin` to the address your browser opens. Keep the default to open nixie
   on this host alone. To open it from another machine,
   [put a proxy that ends HTTPS in front](#put-a-proxy-in-front).
5. To let the assistant run, set `impd_url` and `impd_token_path` in `config.yaml`, and put the
   token of your [sandbox host](sandbox-host.md) in `secrets/impd-token`.
6. In `backup.env`, give the backup job its storage: two restic repositories, a password for each,
   and the variables that restic needs for them. Put no quotes around a value, because Docker takes
   every character after the `=` as part of it. Choose the storage as
   [Back up on a schedule](../runbooks/backup-and-restore.md#back-up-on-a-schedule) says. Keep both
   passwords beside your copy of the root key.
7. Make the store, start nixie, and print the code that signs your browser in:

   ```bash
   docker compose run --rm nixie install
   docker compose up --detach --wait
   docker compose exec nixie nixie enrol-code
   ```

   Expect: `installed /data/nixie.db`, then a code. Open the origin in your browser, and type it.

8. [Connect a model](models.md), because the assistant answers only once it has one. Then see what
   the [other features](connect-services.md) need.

## Change a setting or a secret

1. Edit `config.yaml`, or the file in `secrets/`. Your editor lists every setting when it reads the
   schema at the address on the file's first line.
2. Start again with the change:

   ```bash
   docker compose up --detach --force-recreate --wait
   ```

   Expect: nixie healthy. A plain `up` misses a change inside a file. When nixie doesn't start, find
   the setting to fix in `docker compose logs nixie`. The same log has a `config.unknown_key`
   warning for each name that nixie doesn't know, such as a misspelt one.

To change the port or the address on this host, edit `.env`, and change `origin` with it.

## Put a proxy in front

nixie speaks plain HTTP, and needs an HTTPS origin for any address but `localhost`. Point your proxy
at `NIXIE_BIND` and `NIXIE_PORT` from `.env`.

- Turn off response buffering. Each page reads live changes from a streaming `fetch` response.
- Enable HTTP/2 or HTTP/3 to the browser so tabs can share a connection. On HTTP/1.1 each open
  stream takes a connection, so hidden tabs close their streams.
- Allow WebSocket upgrades for features such as calls and the live desktop.

nixie reads its address from `origin` alone, and trusts no forwarded header.

## Upgrade

1. Read the release notes for a setting that came or went.
2. Run `docker compose stop backup` and wait until the job stops. The old job can remove older keys
   when it publishes a waiting backup.
3. In `compose.yaml`, set each `image` to the new release's, by version and digest. When the
   repository's `deploy/compose/compose.yaml` changed between the two releases, make the same change
   in yours.
4. Start the new release:

   ```bash
   docker compose up --detach --wait
   ```

   Expect: nixie healthy, with your browser still signed in. An upgrade that changes the store first
   copies it to `/data/nixie.db.schema-<n>`.

Before rolling back, even if the upgrade failed, stop nixie and copy every complete
`/data/nixie.db.schema-*` folder to private storage outside the data volume. Check each copy
includes `keys.db`. Older servers remove these keys on startup. Leave the originals in place for the
restore. Then follow
[Go back after an upgrade](../runbooks/backup-and-restore.md#go-back-after-an-upgrade). Run each
`nixie` command there as `docker compose run --rm nixie <command>`. To start the older release, put
its server and setup images back in `compose.yaml`. Keep the new backup image so the old job can't
remove keys.

To list the copies, newest first, run this command in place of the `ls` there. Take the folder on
the first line: `nixie.db.schema-104-2` is newer than `nixie.db.schema-104`, also when their dates
are the same.

```bash
docker compose run --rm --no-deps --entrypoint sh nixie -c 'ls -lt /data/nixie.db.schema-*[0-9]/nixie.db'
```

## Restore a backup

A restore replaces the store, and loses what nixie wrote since the backup. On a new host, do steps 1
to 6 of [Install](#install) first, with the root key and both passwords you kept.

The fetch uses each backup's own keys. If you
[select an older snapshot](../runbooks/backup-and-restore.md#fetch-a-backup-from-storage) from an
earlier release and its original keys are gone, the job checks the newest keys from those releases.
It can't recover words whose keys were removed.

Replace these placeholders in each command:

| Placeholder        | Stands for                                             |
| ------------------ | ------------------------------------------------------ |
| `<restore_volume>` | a new volume for the fetched backup                    |
| `<backup_image>`   | the image of the `backup` service, from `compose.yaml` |

1. When the host you lost still runs, stop both services there, because a backup job that goes on
   can rotate away the backup you want. Stop them on this host too, then let `setup` make the
   folders and copy your secrets, as a new host needs:

   ```bash
   docker compose stop
   docker compose run --rm setup
   ```

2. Make the volume, give it to nixie's user, 10001, and fetch the newest backup into it:

   ```bash
   docker volume create <restore_volume>
   docker run --rm --user 0:0 --entrypoint chown --volume <restore_volume>:/restore <backup_image> 10001:10001 /restore
   docker run --rm --env-file backup.env --volume <restore_volume>:/restore <backup_image> fetch --to /restore/pair
   ```

   Expect: a log line with `"event":"backup.fetched"`. When a repository is a folder of this host,
   mount it in the last command too.

3. Read what the restore would do. It changes nothing yet:

   ```bash
   docker compose run --rm --no-deps --volume <restore_volume>:/restore nixie restore --from /restore/pair
   ```

   Expect: a `warning:` line for each thing you lose or that comes back, then
   `refused unconfirmed:`. Items you forgot after the backup can come back even on the same host.
   [Delete older copies yourself](../runbooks/backup-and-restore.md#after-a-forget).

4. When you accept every warning, restore it, and start nixie:

   ```bash
   docker compose run --rm --no-deps --volume <restore_volume>:/restore nixie restore --from /restore/pair --yes
   docker compose up --detach --wait
   ```

   Expect: `restored /data/nixie.db from /restore/pair`.

5. Sign in again with a new code from `docker compose exec nixie nixie enrol-code`. nixie starts
   held. Check that this is the backup you want. You can
   [go forward to a later one](../runbooks/backup-and-restore.md#go-forward-to-a-later-backup) while
   you still have it. Then press **Resume nixie** in the banner, or run
   `docker compose exec nixie nixie resume`.
6. Once nixie runs on the restored store, remove the volume, because it holds the keys beside the
   data:

   ```bash
   docker volume rm <restore_volume>
   ```
