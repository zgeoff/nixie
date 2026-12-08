# Deployment

A nixie deployment is one server process on one host, and that process owns one data directory.
While the server runs, it is the only writer of the SQLite database in that directory, and the rest
of deployment follows from that: nixie runs as one replica, an upgrade stops the old process before
it starts the new one, a writer lock refuses a second process that starts early, and every other
long-running container reaches nixie over HTTP or through one shared folder and never opens the live
database. The process reads its configuration, its secrets and its definitions source location once,
at start, so a change to any of them takes a restart. nixie ships 3 ways to run it, which by default
run the same image and differ in what starts around it: a Compose recipe, reference Kubernetes
manifests, and a Pulumi component for Kubernetes.

```mermaid
flowchart LR
  browser[Browser] --> proxy[Proxy or ingress]
  proxy -->|/rpc, and /health/* in Compose| nixie[nixie server]
  proxy -->|every other path| web[Web client]
  web -->|API| nixie
  nixie --> data[(Data directory)]
  backup[Backup job] -->|staging folder, by default| data
  gitsync[git-sync] -.->|Pulumi only| defs[Definitions checkout]
  defs --> nixie
  nixie -->|imp.url| impd[impd on the host]
  nixie -.->|spendStop, when set| gateway[Model gateway]
```

The data directory is the one persistent writable folder of nixie's container, `/data` by default,
which holds the databases and every file nixie keeps. The deployment config is a YAML file, at
`/etc/nixie/config.yaml` unless `--config` names another. impd is the daemon that runs
[imps](../../glossary.md), the microVMs that run the conversation and other sandboxed work. A claim
pool is a set of loops that each claim one piece of due work from the database and run it.

[The database](../core/database.md) owns the files in the data directory and what a start does to
them. [Backups](backups.md) owns the backup job and restores, [releases](releases.md) owns what a
release ships and how to move between releases, and [feature switches](feature-switches.md) owns
which config sections turn each feature on. [Credentials](../connectors/credentials.md) owns the
secrets file, and [the model gateway](../policy/model-gateway.md) owns spend counting.

## The server process

The image's `nixie` command runs each of the server's commands by name, and `serve` is the default.
`serve` claims the data directory and migrates the database before it starts any part that serves
HTTP or runs work, so the health endpoint answers only after the migration. Give a startup probe
room for a long migration, as the Kubernetes recipes do.

Both kinds of reset, the full one and the one of the conversations alone, end the process: with exit
0 when the reset finishes, and exit 1 when it fails. Every recipe therefore restarts nixie on any
exit it did not ask for, as Compose's `restart: unless-stopped` and a StatefulSet's pod do. Keep
that restart policy in any recipe of your own, or a reset leaves nixie stopped.

Bun running as PID 1 ignores SIGTERM unless the process handles it, so `serve` waits for the signal
itself. Keep that handler when you change the entry point, or a container stop waits out its grace
period and kills nixie mid-step.

Most other commands, such as `enrol-code` or the memory commands, reach the running server through
the control socket under `run/`, which they find through the config's data directory. Their
container therefore mounts the same data volume and the same config as nixie, as the Compose
recipe's `enrol` service does. `health` calls the HTTP port instead, and `check-encoder` and
`sandbox-manifest` work with no server running.

## The deployment config

nixie refuses to start when a config value fails its schema, or when the config lacks a section
another section needs, such as the `imp` section when the imp sandbox adapter is in use.

A key the release does not know is the exception. When the config fails on unknown keys alone, the
server strips each one, logs it as `config.unknown_key` at warn, and starts. A newer release's key
therefore never stops an older release from starting after a rollback, but a misspelled key is
dropped with at most a warning, and with none when the log level is `error`.

The config holds no secret. A credential or a secret setting is a reference that
[credentials](../connectors/credentials.md) resolves, into the sops-encrypted secrets file or the
credential store, and nixie keeps the plaintext in memory only.

The recipes differ in what restarts nixie after a config change:

- Pulumi generates the names of the component's ConfigMap and Secrets and, by the provider's
  default, replaces them on a change, so a change rolls the pod.
- The reference manifests give the ConfigMap a fixed name, so a change to it leaves the pod running
  on the old config until someone restarts it.
- The Compose recipe bind-mounts `config.yaml`, so a change waits for the next restart of the
  `nixie` service. Its `setup` service copies the secrets file and the age key only when it runs, on
  `up`, so a restart of `nixie` alone reads the old copies.

## The data directory

Every file nixie keeps lives under the data directory, because the container's root filesystem is
read-only and `/tmp` is small scratch space outside the data volume. nixie rewrites a heartbeat
under `run/` while it runs, and the next start reads it to tell how long nixie was down, so deleting
it makes the next start record no outage.

The writer lock sits on the data directory itself, and never on `nixie.db`, because closing any
descriptor on `nixie.db` drops every POSIX lock the process holds on that file, SQLite's included. A
second server or a restore on the same directory fails with "writer lock held by another process".
That lock is the last guard behind the single replica: keep both.

The default backup never sees the live databases or nixie's secrets file, and nixie never holds the
backup passwords; [backups](backups.md) owns which folder each backup container mounts. Docker
creates a named volume owned by root, so the Compose recipe's `setup` service gives the volume to
nixie's user, UID 10001, and makes the staging folder before nixie starts.

## The three recipes

Compose checks health with the image's `HEALTHCHECK`, and Kubernetes probes `/health/live` and
`/health/ready`:

| Part        | Compose recipe                         | Kubernetes manifests                     | Pulumi component                               |
| ----------- | -------------------------------------- | ---------------------------------------- | ---------------------------------------------- |
| Front       | Caddy on one port, loopback by default | Ingress, HTTPS at the ingress            | None: point your own ingress at its 2 Services |
| `/health/*` | to nixie                               | to the web client                        | your ingress decides                           |
| Definitions | `./definitions` bind-mounted           | a ConfigMap, each file mounted by itself | git-sync following one ref of a GitHub repo    |
| Backup job  | always, as a loop                      | none                                     | a CronJob, only when `backup` is set           |

Every recipe runs nixie as one replica, because SQLite takes one writer. A StatefulSet's rolling
update deletes the old pod before it creates the new one, so two pods never hold the database at
once unless someone force-deletes the old pod. The Pulumi component sets the `Parallel` pod
management policy, because `OrderedReady` can stall a rollout while the old pod is unready, so an
apply that fixes a broken pod waits until someone deletes it. The reference manifests set
`OrderedReady`, and can stall that way.

The web client holds no state, no secrets and no database, so in Kubernetes it runs as a Deployment
that can take more than one replica. The Pulumi component orders it after nixie's StatefulSet, so a
first deploy starts the API before the client that calls it. It waits far past Pulumi's default for
each rollout, because a cold start with the model key in place becomes ready only once impd has
pulled the sandbox images and booted the conversation imp.

The front serves nixie's API and the web client from one origin, so the browser's session cookie
reaches both. HTTPS ends in front of the Compose proxy, and the proxy keeps the forwarded protocol
and host from a proxy on a private address, because nixie builds the URLs of a device page's images
from them. The proxy's log drops a bearer ticket from a device page's image path and from a `ticket`
query parameter in each request address it writes, because Caddy writes the address into its error
log even with no access log. Add a pattern to that filter when a ticket moves anywhere else.

Pulumi's backup CronJob mounts nixie's `ReadWriteOnce` claim, so a pod affinity holds it to nixie's
node, the one node that can mount that claim.

## Definitions in a container

nixie polls its definitions folder at `definitions.probe_interval_ms`, and seeds again when, among
other causes, the folder's contents change. [Definitions](../core/definitions.md) owns the seed
itself. Each recipe fills the folder differently:

- In Compose, edits to the bind-mounted folder reach nixie at the next poll.
- The reference manifests mount each ConfigMap file by itself, with `subPath`, because nixie skips
  the links a ConfigMap volume holds. A `subPath` mount never updates, so a definitions change there
  takes a pod restart.
- With Pulumi, git-sync checks out the repo into a shared folder at `/etc/nixie/definitions` and
  swaps the `current` link to each new commit in one rename. The component passes the config through
  unread, so set `definitions.source.path` to `/etc/nixie/definitions/current` yourself.

nixie records the commit of the definitions it seeded only from a checkout like git-sync's, which
[definitions](../core/definitions.md) describes, so from a plain clone the snapshot's content hash
stands in for the commit.

A seed refusal turns the definitions readiness check unready, and that check fails readiness
outright. A seed is refused when the folder breaks a rule, and when the folder is missing, as
`current` is before git-sync's first checkout. The start retries a refused first seed, the poll
seeds again after a later refusal, and readiness passes once a seed applies. Once the poll runs, a
folder that goes missing fails the poll's probe and leaves the last seed's result in place.

## Health and readiness

`/health/live` checks the process and the database. `/health/ready` runs 3 groups of checks, and a
check that outlasts its timeout counts as unready:

- One unready readiness check, of the database or the definitions, makes the endpoint return 503.
- An unready dependency check, of the imp host and its images, the conversation imp, the disk or the
  backups, makes the endpoint return 200 with the status `degraded`, while every readiness check
  passes.
- An advisory check, of whether conversation turns are failing, shows in the report and changes
  neither the status nor the code.

The endpoint returns 200 while a dependency fails, because the container runtime takes a 503
endpoint out of routing and nixie is its only endpoint. Keep a new check that depends on an outside
system in the dependency group, or an outage of that system takes nixie's API down with it. The imp
host and disk checks read the result of their last refresh, so an impd that stops answering shows in
the report only at the next refresh.

The definitions check starts unready at every start. On an empty database the start seeds before it
registers the sandbox images, and with definitions already in force it seeds again only after the
conversation imp starts, which waits for impd unless no model key is stored yet. Readiness therefore
returns 503 after a restart until impd responds in that case, even though the conversation imp is a
dependency check once nixie runs. That dependency check also stays unready until the runners start.

The backups check turns unready before the backup schedule starts, and once more than twice
`backup.interval_minutes` has passed since the later of the schedule's start and the last upload,
unless the config sets `backup.enabled: false`. The reference manifests run no backup job and leave
backups on, so they report `degraded` once twice the interval has passed after start.

The `nixie health` command, which the image's `HEALTHCHECK` runs, exits 0 only on `ready`, and exits
1 on `degraded`. Compose therefore marks a degraded nixie unhealthy. A nixie still degraded when
`up` waits on it holds the web client back and fails `docker compose up --wait`, and one that
degrades later leaves the running web client in place. A Kubernetes probe keeps routing to it.

During a reset, nixie refuses each new `/rpc` call with 503, lets the calls already admitted finish,
and lets health requests through, so nixie's own probes still read its report. The web client's
readiness check calls `/rpc`, so the web client turns unready while the reset runs.

## Claim pools

The server runs its background work in claim pools, sized under the `tasks` and `actions` config
sections, and runs due timers in one more loop. Started tasks claim through a pool of their own, so
their long steps never hold every loop while the conversation waits. With the calls feature on,
calls get their own pool, so a call's turn never waits behind a conversation turn for a loop. An
idle loop polls, and every task pool also wakes when a record commits, because a record can make a
task claimable. [Tasks](../core/tasks.md) and [actions](../core/actions.md) own what a claim does.

An error that escapes a claim loop stops its pool and fails the server, which exits 1 and restarts,
so a pool never runs on silently with fewer loops.

On a stop, each pool stops claiming and waits, up to a fixed grace, for its steps in flight to
commit, and then the stop goes on to the parts after the pools. A claim that completes after the
stop begins starts no step. Set a container's stop grace period past the pools' grace, with room for
the parts that stop after them, as each recipe does. A shorter grace kills steps in flight, and the
next start's restart sweep recovers them, as [tasks](../core/tasks.md#leases-and-generations)
explains.

## impd and the model gateway

impd runs on the host, outside every recipe, and nixie reaches it outbound at `imp.url`. impd
enforces each imp's egress, as [sandboxes](../connectors/sandboxes.md) explains. List each address
of the host in `imp.host_addresses` and the container network's ranges in `imp.egress_deny`, because
nixie refuses public egress without the host addresses and on an impd that does not enforce egress,
and its own outbound checks, such as web fetch's, deny those ranges.

The model gateway is a separate program, which [releases](releases.md) ships, and none of the 3
recipes starts it. nixie uses the gateway only when the config has a `spendStop` section. With
`spendStop` set, the start checks the gateway after it claims the writer and before any work starts.
A refusal from the gateway stops the start. When the gateway gives no answer, the start goes on, and
once the gateway stays silent past a limit, the spend watcher sets the spending stop while the
server stays up, as [the model gateway](../policy/model-gateway.md) explains.
