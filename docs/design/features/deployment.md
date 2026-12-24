# Deployment

You install nixie from published images, with Compose on one host or with a Pulumi component on
Kubernetes. Both run the same image with the same settings, on one data folder and at one address.
To upgrade, you move to the next release, and nixie copies its store before it changes anything.
After a release, one read-only command tells you whether the nixie you run is well.

## The whole feature in code

```yaml
# deploy/compose/compose.yaml, shortened. NEW: v2 has no recipe yet
services:
  setup: # runs at every up, then exits
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
    user: '0:0'
    # makes /data/files and /data/backup, and copies ./secrets into a volume for nixie's user alone
  nixie:
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
    env_file: nixie.env # your settings, such as NIXIE_OWNER_ZONE and NIXIE_IMPD_URL
    environment:
      NIXIE_PORT: '8080'
      NIXIE_LISTEN: 0.0.0.0 # inside the container; refused without an origin
      NIXIE_ORIGIN: ${NIXIE_ORIGIN:-http://localhost:8080} # the address your browser opens
      NIXIE_FILES_DIR: /data/files
      NIXIE_BACKUP_DIR: /data/backup
    ports: ['${NIXIE_BIND:-127.0.0.1}:${NIXIE_PORT:-8080}:8080'] # your own HTTPS proxy goes in front
    volumes: [data:/data, secrets:/run/secrets:ro] # holds nixie-root-key, which the image looks for
    healthcheck: { test: [CMD, nixie, health, --live] }
    restart: unless-stopped # nixie exits when its store's thread ends
    stop_grace_period: 45s
  backup:
    image: ghcr.io/zgeoff/nixie-backup:<version>@<digest>
    command: [loop] # NEW, from the backups feature: looks every minute for a backup to ship
    env_file: backup.env # the storage's addresses and passwords, which nixie never gets
    volumes:
      - { type: volume, source: data, target: /backup, volume: { subpath: backup } }
      - { type: volume, source: data, target: /files, read_only: true, volume: { subpath: files } }
```

```sh
docker compose run --rm nixie install      # once: makes the store
docker compose up --detach --wait
docker compose exec nixie nixie enrol-code # prints the code that signs your browser in
```

```ts
// NEW: @heynixie/pulumi-k8s
const nixie = createNixie('nixie', {
  namespace,
  image, // by tag and digest
  origin: 'https://nixie.example.com',
  rootKey, // a Pulumi secret, mounted as a file
  storageClassName, // a local filesystem, because nixie refuses a network one
  settings: { NIXIE_OWNER_ZONE: 'Europe/Lisbon', NIXIE_IMPD_URL: impd.url },
  secretFiles: { NIXIE_IMPD_TOKEN_PATH: impd.token }, // mounted, and the setting gets the path
  backup: { environment }, // every five minutes, with the image of the component's own release
});
nixie.service; // your ingress points here, at port 8080
```

```sh
bun verify use --target prod # NEW: the nixie you run, which it only reads
bun verify doctor            # its version, its health and its latest errors
```

Deployment has no operations and no rules. Whoever holds the host or the cluster may do all of it,
and the assistant can do none of it.

## What changes from v1, and why

- **nixie serves the web client itself.** Compose publishes nixie's port, on the host's loopback
  unless you set `NIXIE_BIND`, and there is one server to start.
- **Settings are `NIXIE_*` variables, and there is no `config.yaml`.** nixie refuses to start on a
  `NIXIE_` name it doesn't know, so a typo can't switch something off unseen.
- **Secrets are mounted files.** The files are the root key, the sandbox host's token and a first
  model key. You paste every other key in the app, and nixie seals it.
- **Installing is a step of its own.** When a volume goes missing, `nixie start` refuses, and never
  comes up as an empty nixie that looks well.
- **The image names its own sandbox images.** v1 carried a list in the image and checked the
  configuration against it. In v2 the release sets `NIXIE_MODEL_IMAGE` and `NIXIE_CODE_IMAGE` as
  defaults inside the image, so the images match the release and there is nothing to check.
- **The model gateway and the Git sync of definitions go.** nixie holds each provider's key, and
  keeps rules, skills and prompts itself.
- **An older release refuses a store that a newer one upgraded.** The copy from before the upgrade
  is the way back, so no release has to read the next one's data.
- **The plain Kubernetes files and the upgrade guide go.** The component covers Kubernetes, and the
  release notes say what an upgrade does.

Everything else stays as in v1. A builder could overlook these seven:

- A tag never moves to another digest, and the sandbox images get their tags before nixie's, so a
  release never names an image that is missing.
- One writer holds a data folder. A second one fails to start.
- A changed setting or secret restarts nixie by itself in the Pulumi component.
- A feature that a release leaves out keeps its data, and its queued work waits.
- Each image gets an attestation of where it was built, with three attempts, because the public log
  that takes them fails now and then.
- `nixie sandbox-manifest` prints the sandbox images that a release needs, so a script can load them
  onto the sandbox host before nixie rolls.
- The Pulumi component can run a backup script of your own in place of nixie's job.

### What shouldn't come along

- **The web image and the Caddy proxy.** The proxy put two servers at one address, and kept the
  tickets in an address out of its own log. With one server it has nothing left to do.
- **The component's aliases for a stack that declared nixie by hand.** v2 starts with a new store,
  so no resource has to keep its old name.

## Choices only you can make

- **Which host commands come back?** v1 has a command on the host for nearly everything, such as
  pausing nixie, stopping a task and editing a memory. v2 has the ones that run the machine. My pick
  is to bring back the ones you need when no browser can sign in: `pause`, `resume`, `recovery`,
  `sessions` and the `task-` commands. Pages do the rest.
- **Should nixie go on decrypting a SOPS file itself?** v1 reads one encrypted file, which can sit
  in your deployment's repository. My pick is no, because three files are left, and Pulumi and SOPS
  each write them without nixie's help. The cost is a decrypt step of your own with Compose.

## The detail

### Images and settings

| Image          | Holds                                           | Built today |
| -------------- | ----------------------------------------------- | ----------- |
| `nixie`        | the server, the web client and the search model | yes         |
| `nixie-code`   | the sandbox that the model's code runs in       | yes         |
| `nixie-backup` | the backup job and restic, at a pinned checksum | no          |

- `NIXIE_MODEL_IMAGE` defaults to the Bun image that nixie's own image is built on, by digest,
  because the model's guest needs only Bun. `NIXIE_CODE_IMAGE` defaults to the release's
  `nixie-code`.
- Today nixie refuses `NIXIE_CODE_IMAGE` when the sandbox host's settings are unset. That refusal
  goes, because the image always sets it. With no `NIXIE_IMPD_URL`, nixie runs with no model.
- A setting you give wins over the default, so the sandbox images can come from your own registry.
- Each feature that needs another sandbox image, such as the computer, adds its default the same
  way.
- Each service but `setup` runs as user 10001 on a read-only root, with no capabilities and no new
  privileges. Besides its mounts, it writes only to a small tmpfs at `/tmp`.

### Compose

- The folder holds `compose.yaml`, `nixie.env`, `backup.env` and `secrets/`. You edit the last
  three, so an upgrade replaces `compose.yaml` whole.
- `setup` is the only service that runs as root. It has no network and keeps two capabilities,
  `CHOWN` and `DAC_READ_SEARCH`, because the files in `secrets/` belong to your own user on the
  host.
- The backup job mounts two folders inside the data volume, and Docker refuses to mount one that is
  missing. So `setup` makes both, side by side, because nixie refuses one inside the other.
- `nixie install` refuses when a store is already there, and changes nothing.
- For any address but `localhost`, put a proxy that ends HTTPS in front, and set `NIXIE_ORIGIN`. The
  proxy has to pass a request that upgrades to a socket. It also has to speak HTTP/2, because a
  browser opens only six connections to an HTTP/1.1 address, and each nixie window holds one.
- nixie reads its address from `NIXIE_ORIGIN` alone, and trusts no forwarded header.

### The Pulumi component

- It makes a volume claim, an install job, a StatefulSet of one replica, a service, and a backup
  CronJob when you give `backup`.
- The install job belongs to the claim, and a new release never starts it again. When you give
  `claimName`, the component makes neither, and uses a claim that you filled with a restore or an
  import.
- The pod sets `enableServiceLinks: false`. Kubernetes otherwise adds variables such as
  `NIXIE_SERVICE_HOST`, and nixie refuses names it doesn't know. The pod mounts no service account
  token.
- The startup and liveness probes ask `/health/live`, and the readiness probe `/health/ready`. A
  long upgrade is live and not ready, so nothing restarts nixie in the middle of one.
- The pod gets 45 seconds to stop. nixie waits 30 for the steps under way to commit. A rollout may
  take 30 minutes, because the first start waits for the sandbox host to pull its images.
- Each secret and the settings get a generated name, so a change restarts the pod.
- `backup` also takes `image`, `pullSecret`, `schedule`, `timeZone` and `script`, as in v1. A
  `script` runs on the whole data volume, in place of the image's job. `createNixie` also takes
  `dependsOn`, which every resource waits for.
- The backup pod runs on nixie's node, because both mount one claim. One backup job runs at a time,
  and a failed one waits for the next. An init container makes both folders in each pod.

### A release

1. release-please keeps one release pull request open. Merging it starts the release.
2. The images job builds all three images from that commit, by digest, puts the sandbox images'
   digests into nixie's, and attests each one.
3. The recipe job starts the Compose recipe on those digests. It installs, signs a browser in with a
   code, ships a backup to a folder, and restarts. It also checks that nixie's container holds none
   of the backup's passwords.
4. The release job tags the code image, then the backup image, then nixie's. It refuses a tag that
   already names another digest, and checks that each image can be pulled with no sign-in.
5. The same job publishes the Pulumi component and the API contract to npm, then writes the release
   notes. They list each image with its digest, each new migration, and each setting that came or
   went. It uploads `release.json` last, which gives a script the same facts.

A step that fails can start again, because each one finds what it already did. Before you merge a
release, run the [tests on a real sandbox host](../../runbooks/imp-isolation-tests.md), because CI
has none.

### The prod target

| Command             | What it reads                                                         | When it passes                                    |
| ------------------- | --------------------------------------------------------------------- | ------------------------------------------------- |
| `doctor`, version   | the pod's image, and the image that the StatefulSet asks for          | They match, and match `NIXIE_PROD_VERSION` if set |
| `doctor`, health    | `/health/ready`, and the log's lines about each part                  | The word is `ready`                               |
| `doctor`, errors    | the log's lines at `error`, from the last hour or since a later start | There are none                                    |
| `prod health`       | the same word, and each part that is down with its reason             | The word is `ready`                               |
| `prod conversation` | `conversation.read`                                                   | nixie answers. It prints a count and no text      |
| `prod mail`         | the mailbox's read, once the mail feature lands                       | nixie answers. It prints no mail                  |
| `prod tasks`        | `tasks.list`                                                          | nixie answers. It prints a count and no text      |

- `/health/ready` answers one word, so the check takes each part from its last `health.part_unready`
  or `health.part_ready` line since nixie started.
- The kubeconfig can only read, and the token comes from the file at `NIXIE_READER_TOKENS`, whose
  sessions can only read. `bun verify` refuses every other command with exit 3 and `read-only`, and
  sends nothing.
- It reads a nixie on Kubernetes. On a Compose host, `nixie health` prints the same report.
- The variables keep v1's names: `NIXIE_PROD_KUBECONFIG`, `NIXIE_PROD_URL`, `NIXIE_PROD_TOKEN` and
  `NIXIE_PROD_VERSION`.

### When something goes wrong

- **A new release refuses your store.** It copied the store first, so it logs the way back and
  exits. The recipe starts it again, with the same answer and the same copy. Stop nixie, and run
  `nixie restore --from <copy> --yes` with the new image. Then start the old one. It starts as it
  was, with nobody signed out.
- **The host restarts.** nixie starts by itself. When it was off for more than 10 minutes, it tells
  the assistant.
- **You upgrade while nixie is paused.** It stays paused.

## How it's built

nixie's image, the code image, their checks in CI and the host commands that run the machine are
built. These steps are left:

1. Set the two sandbox images as defaults in nixie's image, print them with `sandbox-manifest`, and
   drop the refusal of a code image on its own.
2. Add the backup image, from v1's `apps/backup-job/Dockerfile`.
3. Add `deploy/compose` and the recipe job, with v1's checks in `scripts/compose/`.
4. Add `deploy/pulumi-k8s`, tested on Pulumi's mocks as in v1.
5. Add the release jobs, with v1's `scripts/release/` and its `attest-image` action, and the setup
   guides for Compose and Kubernetes.
6. Add the `prod` target to `bun verify`, with its reference page.

Port these v1 tests:

- `deploy/pulumi-k8s/src/create-nixie.test.ts`
- `check-backup-credentials`, `check-backup-published`, `check-pinned-digests` and
  `check-sign-in-code` in `scripts/compose/`
- `tag-images`, `write-release-notes`, `publish-release-assets` and `publish-release-json` in
  `scripts/release/`
- `build-prod-endpoints`, `collect-error-events`, `pick-health-refusal` and `pick-version-refusal`
  in `verify/src/verify/prod/`

These prove it:

- The recipe job passes on the images that the release then tags.
- `bun verify doctor` on `prod` passes after a deploy. When a part is down, it fails and names the
  part.
- `bun verify` on `prod` refuses a command that sends a message, and nixie receives no request.
- On a cluster, a new release rolls out with no second install, and the same browser is still signed
  in.
