# Deployment

You install nixie from published images, with Compose on one host or with a Pulumi component on
Kubernetes. Both run the same image with the same settings, on one data folder and at one address.
To upgrade, you move to the next release, and nixie copies its store before it changes anything.
After a release, one read-only command tells you whether the nixie you run is well.

## The whole feature in code

```yaml
# config.yaml, NEW: what nixie needs to know about this machine. An editor checks it as you type
origin: https://nixie.example.com # the address your browser opens
owner_zone: Europe/Lisbon
impd_url: https://sandboxes.example.com # the sandbox host
impd_token_path: /run/secrets/impd-token # a secret stays in a file of its own
```

```sh
# with deploy/compose/compose.yaml, which is NEW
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
  rootKey, // 32 bytes in base64, a Pulumi secret, mounted as a file
  storageClassName, // a local filesystem, because nixie refuses a network one
  settings: { owner_zone: 'Europe/Lisbon', impd_url: impd.url }, // written into a config.yaml
  secretFiles: { impd_token_path: impd.token }, // mounted, and the setting gets the path
  backup: { environment }, // every five minutes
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
- **The settings file is a flat list.** v1 groups its settings in `config.yaml`. In v2 each key is
  the name of one setting, so every setting also works as a variable, which is how the image sets
  its own defaults.
- **Secrets are mounted files.** The files are the root key, the sandbox host's token, a first model
  key, the key of each [model at home](models.md#the-settings-file), the tokens that may only read,
  and the key of the captcha solver, at `captcha_solver_key_path`, which the
  [computer](computer.md#challenges) uses. Both recipes mount each one that you give. In the
  component, name a home model's file by the ID of its entry, as `home_models.attic.key_path`. You
  paste every other key in the app, and nixie seals it. With so few files left, nixie decrypts no
  SOPS file. With Compose, you decrypt yours before the start.
- **Installing is a step of its own.** When a volume goes missing, `nixie start` refuses, and never
  comes up as an empty nixie that looks well.
- **The image names its own sandbox images.** v1 carried a list in the image and checked the
  configuration against it. In v2 the release sets `NIXIE_MODEL_IMAGE` and `NIXIE_CODE_IMAGE` as
  defaults inside the image, so the images match the release and there is nothing to check.
- **The model gateway and the Git sync of definitions go.** nixie holds each provider's key, and
  keeps rules, skills and prompts itself.
- **nixie reads its address from `origin` alone.** v1 takes it from the headers of the proxy that it
  ships. v2 has one server and ships no proxy.
- **Fewer commands run on the host.** The commands for rules, cards and mandates stay, all but the
  two about conflicts between files. Every command runs as an action, so the rules judge it.
- **An older release refuses a store that a newer one upgraded.** The store records the version of
  each stored shape, and a release opens only the shapes that it knows. The copy from before the
  upgrade is the way back, so no release has to read the next one's data. The cost is that you lose
  what was written since the upgrade, where v1 could often go back and keep it.
- **The plain Kubernetes files and the upgrade guide go.** The component covers Kubernetes, and the
  release notes say what an upgrade does.
- **`nixie reset` goes, all but `nixie reset --only memories`,** which
  [memory](memory.md#the-commands-on-the-host) has. "Start fresh" in the
  [conversation](conversation.md) covers a clean start. To erase everything, delete the data folder
  and install again.

Everything else stays as in v1. A builder could overlook these eight:

- A setting that nixie doesn't know never stops the start. nixie logs a warning with its name and
  starts without it. A value that it can't read stops the start.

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

## The detail

### Where a setting lives

One rule holds for every feature:

| What it is                                    | Where it lives                                  | Example                               |
| --------------------------------------------- | ----------------------------------------------- | ------------------------------------- |
| something you would change while nixie runs   | on a page in the app                            | how often threads wake each other     |
| something that describes the machine          | in the deployment's settings                    | the address of the sandbox host       |
| any other number that v1's `config.yaml` sets | in the deployment's settings, with v1's default | the shortest gap between reminders    |
| any other number that tunes a feature         | in the feature's code                           | how often nixie tries a request again |

### Images and settings

| Image            | Holds                                           | Built today |
| ---------------- | ----------------------------------------------- | ----------- |
| `nixie`          | the server, the web client and the search model | yes         |
| `nixie-code`     | the sandbox that the model's code runs in       | yes         |
| `nixie-computer` | the one lasting desktop, with its browser       | yes         |
| `nixie-backup`   | the backup job and restic, at a pinned checksum | no          |

- `NIXIE_MODEL_IMAGE` defaults to the Bun image that nixie's own image is built on, by digest,
  because the model's guest needs only Bun. `NIXIE_CODE_IMAGE` defaults to the release's
  `nixie-code`.
- Today nixie refuses `NIXIE_CODE_IMAGE` when the sandbox host's settings are unset. That refusal
  goes, because the image always sets it. With no `NIXIE_IMPD_URL`, nixie runs with no model,
  because the model works only inside a sandbox.
- `NIXIE_CONFIG_PATH` names the settings file, a YAML mapping, and both recipes set it. Each key is
  a setting's name in lower case without `NIXIE_`, so `owner_zone` is `NIXIE_OWNER_ZONE`. A setting
  that takes several values takes a list.
- Every setting also works as a variable, which the image and the recipes use for their defaults. A
  key in the file wins over the variable. You write only the file.
- nixie refuses a settings file that is missing, that isn't a mapping, or that holds a value it
  can't read. It names the setting, and never prints the value.
- `config.schema.json` describes the file for your editor. A release attaches it, and compares it
  with the last release's to list each setting that came or went.
- nixie logs a warning for each key of the file and each `NIXIE_` name that it doesn't know, and
  starts without it.
- The backup image sets `NIXIE_BACKUP_DIR=/backup` and `NIXIE_FILES_DIR=/files`, where both recipes
  mount the two folders. The job warns of a `NIXIE_` name that it doesn't know, too.
- A setting you give wins over the default, so the sandbox images can come from your own registry.
- Each feature that needs another sandbox image adds its default the same way. The computer has
  `NIXIE_COMPUTER_IMAGE`, for the `nixie-computer` image.
- A setting that holds several named values, such as `mcp_tool_overrides`, takes a mapping.
- Each service but `setup` runs as user 10001 on a read-only root, with no capabilities and no new
  privileges. Besides its mounts, it writes only to a small tmpfs at `/tmp`.

These settings belong to the features, with v1's defaults. The page of each one says what it means:

| Page                                            | Settings, with their defaults                                                                                                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Tasks](tasks.md)                               | `tasks_runners` (3)                                                                                                                                                 |
| [Reminders](reminders.md)                       | `reminders_min_gap_minutes` (15)                                                                                                                                    |
| [Spending](spending.md)                         | `display_currency` (none), `rates_url`                                                                                                                              |
| [Wallet](wallet.md)                             | `wallet_conversion_margin` (0.03)                                                                                                                                   |
| [Devices](devices.md)                           | `passkey_window_minutes` (10)                                                                                                                                       |
| [Rules](rules.md#settings)                      | the 11 of `proposed_rules_`, `mandates_` and `approvals_`, listed there                                                                                             |
| [Models](models.md#the-settings-file)           | the 4 of `compaction_`, the 4 of `request_copies` and `home_models`, listed there, and `model_calls_per_turn` (100), `unanswered_requests` (3), `key_warn_days` (3) |
| [Notifications](notifications.md)               | `notice_presence_seconds` (120), `notice_batch_seconds` (30)                                                                                                        |
| [Computer](computer.md)                         | `computer_locale` (none), `computer_idle_hand_back_minutes` (30), `computer_handover_expiry_minutes` (60), and the 2 of the captcha solver                          |
| [Mail](mail.md)                                 | `mail_host_poll_interval` (30s), `mail_session_url`, `wake_rules_window` (15m), `wake_rules_reply_expiry` (7d)                                                      |
| [Texts](texts.md)                               | `texts_poll_interval` (20s), `texts_provider_url`                                                                                                                   |
| [Google](google.md)                             | `google_gmail_poll_interval` (2m), `google_break_notice` (2d)                                                                                                       |
| [MCP servers](mcp.md)                           | `mcp_listing_timeout_seconds` (10), `mcp_result_text_chars` (100000), `mcp_tool_overrides` (none)                                                                   |
| [Web search and fetch](web-search-and-fetch.md) | the 13 of `web_fetch_` and the 3 of `search_`, listed there                                                                                                         |
| [Coding](coding.md)                             | `coding_tool_wait_ms` (5000), `coding_wake_started`, `coding_wake_joined`                                                                                           |
| [Memory](memory.md)                             | the 7 of `memory_`, listed there                                                                                                                                    |
| [Wall screens](wall-screens.md)                 | `screens_package_registry` (`https://registry.npmjs.org`)                                                                                                           |
| [Vault](vault.md)                               | `vault_pending_notice_after` (7d), `vault_dumps_kept` (50)                                                                                                          |
| [Projects](projects.md)                         | `projects_project_bytes` (268435456), `projects_total_bytes` (4294967296)                                                                                           |
| [Outages](#when-something-goes-wrong)           | `outage_notice_minutes` (10)                                                                                                                                        |
| [Notebook](notebook.md)                         | `notebook_max_notes` (250), `notebook_note_chars` (50000)                                                                                                           |

### Compose

```yaml
# deploy/compose/compose.yaml, shortened. NEW: v2 has no recipe yet
services:
  setup: # runs at every up, then exits
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
    user: '0:0'
    # makes /data/files and /data/backup, and copies ./secrets into a volume for nixie's user alone
  nixie:
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
    depends_on: { setup: { condition: service_completed_successfully } }
    environment:
      NIXIE_CONFIG_PATH: /etc/nixie/config.yaml # your settings, such as origin
      NIXIE_PORT: '8080'
      NIXIE_LISTEN: 0.0.0.0 # inside the container; refused without an origin
      NIXIE_FILES_DIR: /data/files
      NIXIE_BACKUP_DIR: /data/backup
      NIXIE_REQUEST_COPIES_DIR: /data/request-copies # no backup takes it
    ports: ['${NIXIE_BIND:-127.0.0.1}:${NIXIE_PORT:-8080}:8080'] # your own HTTPS proxy goes in front
    volumes:
      - data:/data
      - secrets:/run/secrets:ro # holds nixie-root-key, which the image looks for
      - ./config.yaml:/etc/nixie/config.yaml:ro
    healthcheck: { test: [CMD, nixie, health] } # passes once every part it depends on is well
    restart: unless-stopped # nixie exits when its store's thread ends
    stop_grace_period: 45s
  backup:
    image: ghcr.io/zgeoff/nixie-backup:<version>@<digest> # sets NIXIE_BACKUP_DIR and NIXIE_FILES_DIR
    depends_on: { setup: { condition: service_completed_successfully } }
    command: [loop] # NEW, from the backups feature: looks every minute for a backup to ship
    env_file: backup.env # the storage's addresses and passwords, which nixie never gets
    volumes:
      - { type: volume, source: data, target: /backup, volume: { subpath: backup } }
      - { type: volume, source: data, target: /files, read_only: true, volume: { subpath: files } }
```

- The folder holds `compose.yaml`, `.env`, `config.yaml`, `backup.env` and `secrets/`. You copy the
  folder from the repository, as in v1, and set the images to a release's digests.
- `config.yaml` holds nixie's own settings, and comes with `origin: http://localhost:8080`. After
  you change it or a secret, run `docker compose up --detach --force-recreate --wait`, because
  Compose doesn't see a change inside either. `.env` holds the two that only Compose reads:
  `NIXIE_BIND` and `NIXIE_PORT`, the address and port on the host. When you change the port, change
  the origin with it.
- `setup` is the only service that runs as root. It has no network and keeps two capabilities,
  `CHOWN` and `DAC_READ_SEARCH`, because the files in `secrets/` belong to your own user on the
  host.
- The backup job mounts two folders inside the data volume, and Docker refuses to mount one that is
  missing. So `setup` makes both, side by side, because nixie refuses one inside the other.
- You restore as in v1. Stop both services and make a volume for the copy, owned by user 10001.
  Fetch into `/restore/pair` with `docker run` on the backup image, given `backup.env` and that
  volume alone. Then run
  `docker compose run --rm --no-deps -v <restore_volume>:/restore nixie restore --from /restore/pair --yes`.
  Once nixie runs on the restored store, remove the volume, because it holds the keys beside the
  data.
- `setup` runs beside a nixie that is up, such as when you change a secret. So it changes a folder
  only when nixie's user doesn't own it yet, and replaces each secret in one rename.
- `nixie install` refuses when a store is already there, and changes nothing.
- For any address but `localhost`, put a proxy that ends HTTPS in front, and set `origin` in
  `config.yaml`. The proxy has to pass a request that upgrades to a socket. It also has to speak
  HTTP/2, because a browser opens only six connections to an HTTP/1.1 address, and each nixie window
  holds one.
- nixie reads its address from `origin` alone, and trusts no forwarded header.

### The host commands

| Command                                                                     | What it does                                          |
| --------------------------------------------------------------------------- | ----------------------------------------------------- |
| `nixie pause`, `nixie resume`                                               | Holds everything nixie would start, and lets it go on |
| `nixie recovery`                                                            | Prints what the last restore cut                      |
| `nixie task-pause <id>`, `nixie task-resume <id>`                           | Holds one task, and lets it go on                     |
| `nixie task-interrupt <id>`                                                 | Ends the turn that the task works on now              |
| `nixie task-stop <id>`                                                      | Ends one task for good                                |
| `nixie rules list`, `nixie mandates list`, `nixie mandates end`             | Lists the rules, lists the mandates, and ends one     |
| `nixie proposals list`, `nixie proposals approve`, `nixie proposals reject` | Lists the waiting cards, and answers one              |

These pages hold the rest: [rules](rules.md#the-hosts-commands), [devices](devices.md),
[memory](memory.md#the-commands-on-the-host) and [spending](spending.md).

- Each runs the operation that the app's button runs, as the host's own actor, so the rules judge it
  and the activity shows it. One starter rule, `allow-host-tasks`, allows an interrupt and a stop
  from the host.
- `nixie task-interrupt` reads the task with `tasks.read` for the thread that works now, and ends
  the turn there. Each task run of a one-off has a thread of its own, so the task's ID alone doesn't
  name it.
- The capabilities table and `HOST_ACTIONS` (NEW) name what the host may call for these commands:
  `kernel.pause`, `kernel.resume`, `threads.read-restored`, `agent.interrupt`, `tasks.read` and
  `tasks.stop`. All six are NEW for the host. [Rules](rules.md#the-hosts-commands) lists the
  operations of its own commands.
- The host socket takes the operation's name, and refuses any that `HOST_ACTIONS` doesn't hold. A
  command of another feature, such as [spending](spending.md), uses the same call, so the socket
  needs no new one.
- v1's `task-restart` and `task-close` stay out, because v2 has no operation for them.
  [Tasks](tasks.md) says why.

### The Pulumi component

- It makes a volume claim, an install job, a StatefulSet of one replica, a service, and a backup
  CronJob when you give `backup`.
- The install job belongs to the claim, and a new release never starts it again. When you give
  `claimName`, the component makes neither, and uses an existing claim, such as one you restored
  from a backup. The claim outlives the stack, because it holds everything nixie knows.
- You restore with a Kubernetes job of your own, which the guide has: one container fetches the
  backup, and the next restores it. On a new cluster, the job first moves the store that the install
  made aside, because nixie refuses a backup over a store whose keys are newer.
- When you stop an update that waits for a release that can't start, put the old image back with
  `pulumi up --refresh`. Pulumi otherwise finds nothing to change, because it never recorded what
  the stopped update did.
- The pod sets `enableServiceLinks: false`. Kubernetes otherwise adds a `NIXIE_PORT` of its own,
  which nixie can't read. The pod mounts no service account token.
- The startup and liveness probes ask `/health/live`, and the readiness probe `/health/ready`. A
  long upgrade is live and not ready, so nothing restarts nixie in the middle of one.
- The pod gets 60 seconds to stop. nixie waits 30 for the steps under way to commit. A rollout may
  take 30 minutes, because the first start waits for the sandbox host to pull its images.
- The pod sets the same folders as Compose does, `NIXIE_REQUEST_COPIES_DIR` too.
- Each secret and the settings get a generated name, so a change restarts the pod.
- `backup` also takes `image`, `pullSecret`, `schedule`, `timeZone` and `script`, as in v1. A
  `script` runs on the whole data volume, in place of the image's job. `createNixie` also takes
  `dependsOn`, which every resource waits for.
- The backup pod runs on nixie's node, because both mount one claim. One backup job runs at a time,
  and a failed one waits for the next. An init container makes both folders in each pod.

### A release

1. release-please keeps one release pull request open. The release job merges it by itself once its
   checks pass, and that starts the release.
2. The images job builds every image from that commit, by digest, puts the sandbox images' digests
   into nixie's, and attests each one.
3. The recipe job starts the Compose recipe on those digests. It installs, signs a browser in with a
   code, ships a backup to a folder, and restarts. It also checks that nixie's container holds none
   of the backup's passwords.
4. The release job tags the sandbox images, then the backup image, then nixie's. It refuses a tag
   that already names another digest, and checks that each image can be pulled with no sign-in.
5. The same job publishes the Pulumi component and the API contract to npm, then writes the release
   notes. They list each image with its digest, each new migration, and each setting that came or
   went. It uploads `config.schema.json`, then `release.json`, which gives a script the same facts.

A step that fails can start again, because each one finds what it already did. No release waits for
you. CI has no real sandbox host, so a change to the sandboxes has its
[tests on one](../../runbooks/imp-isolation-tests.md) before that change merges.

### The prod target

| Command             | What it reads                                                                                      | When it passes                                             |
| ------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `doctor`, version   | the pod's image, and the image that the StatefulSet asks for                                       | They match, and match `NIXIE_PROD_VERSION` if set          |
| `doctor`, health    | `/health/ready`, and the log's lines about each part                                               | The word is `ready`                                        |
| `doctor`, errors    | the log's lines at `error`, from the last hour or since a later start                              | There are none                                             |
| `prod health`       | the same word, and each part that is down with its reason                                          | The word is `ready`                                        |
| `prod conversation` | `conversation.read`                                                                                | nixie answers. It prints a count and no text               |
| `prod mail`         | the mailbox's health in the log, and the reads that failed since the check mail was sent, as in v1 | The mailbox is read, and no read failed. It prints no mail |
| `prod tasks`        | `tasks.list`                                                                                       | nixie answers. It prints a count and no text               |

- The check takes each part from its last `health.part_unready` or `health.part_ready` line since
  nixie started.
- `prod mail` counts a mail that nixie can't read as a failed read. It gives the names of the log
  lines and leaves out their reasons, because a reason can quote a mail.
- The kubeconfig can only read, and the token comes from the file at `NIXIE_READER_TOKENS`, whose
  sessions can only read. `bun verify` refuses every other command with exit 3 and `read-only`, and
  sends nothing.
- It reads a nixie on Kubernetes. On a Compose host, `nixie health` prints the same report.
- The variables keep v1's names: `NIXIE_PROD_KUBECONFIG`, `NIXIE_PROD_URL`, `NIXIE_PROD_TOKEN` and
  `NIXIE_PROD_VERSION`.

### When something goes wrong

- **A new release refuses your store.** It logs the way back and exits, and the recipe starts it
  again with the same answer. When a step of the upgrade failed, nothing in the store changed, so
  start the release you had. When the upgrade had already changed the store, stop nixie, and run
  `nixie restore --from <copy> --yes` with the new image, with the copy that the log names. Then
  start the old one. Either way it starts as it was, with nobody signed out.
- **A release starts well, and turns out bad.** The copy from before the upgrade is still there, in
  `/data/nixie.db.schema-<n>`, and loses its own keys at the first good start. Stop nixie, restore
  that copy beside the store that is in place, which lends its keys, then start the old release. You
  lose everything since the upgrade. nixie starts paused.
- **The host restarts.** nixie starts by itself. When it was off for longer than
  `outage_notice_minutes`, 10 unless you change it, and something came due meanwhile, it tells the
  assistant.
- **You upgrade while nixie is paused.** It stays paused.

## How it's built

nixie's image, the code image, their checks in CI and the host commands that run the machine are
built. These steps are left:

1. Set the two sandbox images as defaults in nixie's image, print them with `sandbox-manifest`, and
   drop the refusal of a code image on its own.
2. Add the backup image, from v1's `apps/backup-job/Dockerfile`, with v2's two folder settings in
   place of `NIXIE_BACKUP_STAGING_DIR`. Add the job's `loop` and `NIXIE_BACKUP_POLL_SECONDS` with
   it, as the [backups](backups.md) feature describes them, because the Compose recipe runs the
   loop.
3. Add the settings file: `NIXIE_CONFIG_PATH`, its loader and `config.schema.json`. Have nixie and
   the backup job log a setting that they don't know, where today `readSettings` refuses it and the
   start ends. Read `outage_notice_minutes` in place of the fixed 10 minutes. Then add
   `deploy/compose` and the recipe job, with v1's checks in `scripts/compose/`.
4. Add `deploy/pulumi-k8s`, tested on Pulumi's mocks as in v1.
5. Add the release jobs, with v1's `scripts/release/` and its `attest-image` action, and the setup
   guides for Compose and Kubernetes.
6. Add the `prod` target to `bun verify`, with its reference page.
7. Replace the fixed commands of the host socket, in `adapters/local-server`, with one call that
   takes an operation's name. Then add the host's grants, `HOST_ACTIONS`, `allow-host-tasks` and the
   commands for the pause and for tasks. The commands of another feature join with that feature.

Port these v1 tests:

- `deploy/pulumi-k8s/src/create-nixie.test.ts`
- the checks of the backup credentials, the published backup, the pinned digests and the sign-in, in
  `scripts/compose/`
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
