# Kubernetes

nixie ships reference manifests for Kubernetes in `deploy/kubernetes/`, and a
[Pulumi component](#the-pulumi-component) for a deployment that runs Pulumi. A deployment repo keeps
its own copy of the manifests with its host name, impd's URL, its address ranges and its model
profiles in place of the placeholders. SQLite allows one writer, so nixie runs as one pod, the one
writer of its volume. The web server runs beside it with no state, and one ingress puts both behind
one host name. The manifests hold no host, cloud or tailnet detail, because the repo is public.

[The server](./server.md) covers the process the pod runs, its configuration and secrets, and how it
stops, and [the database](../core/database.md#the-single-writer) covers the writer lock.
[Backups](backups.md) covers the snapshot sets that the component's backup job ships.

```mermaid
flowchart LR
  I["ingress"] -->|"/rpc"| N["nixie StatefulSet<br>one replica"]
  I -->|"every other path"| W["web Deployment"]
  W -->|"Service"| N
  N --> V[("data volume<br>ReadWriteOnce")]
  N -->|"outbound"| D["impd on the node"]
```

## nixie's pod

nixie runs as a StatefulSet of one replica, with its data directory on a `ReadWriteOnce` volume from
the StatefulSet's claim template. A rolling update of a StatefulSet deletes the old pod and creates
the new one only once the old pod is gone, so two nixie processes never run on the volume at once.
The writer lock in the data directory guards the same rule a second time: a process that finds the
lock held exits instead of writing. The pod's stop grace exceeds the claim pools' grace, so a
rollout's stop lets the steps in flight commit and the writer close before the runtime kills the
process.

The pod mounts 3 sources read-only at `/etc/nixie`: the configuration from a ConfigMap, and the
encrypted secrets file and its age key from one Secret. nixie decrypts the file in its own process
at start, so no plaintext secret reaches the pod's spec, its environment or its disk. The Secret's
file mode is written in decimal, because YAML 1.1 reads `0440` as octal and YAML 1.2 reads it as
decimal, and a deployment's own tooling may use either.

The definitions mount one file at a time from their own ConfigMap. A ConfigMap volume presents each
key as a link into a hidden folder, and the path source skips every link, so a whole-volume mount
would seed no persona. A deployment that keeps its definitions in a repo replaces that ConfigMap
with its own source.

The pod runs as nixie's fixed non-root user on a read-only root filesystem with every capability
dropped, and the namespace enforces the restricted Pod Security Standard. The pod mounts no service
account token, because nixie never calls the Kubernetes API.

## impd and the address ranges

impd runs on the node, outside the cluster, and nixie's pod reaches it outbound by the URL in the
configuration. imp delivers each reverse-forward connection over nixie's own connection to impd, so
the pod declares no port for its tools. The configuration lists every address of the node and the
cluster's pod and service ranges as internal, because a fetch sandbox with public egress could
otherwise reach the node's services and every pod through the node's forwarding. The placeholders
hold k3s's default pod and service ranges and a documentation address for the node.

## The web server and the ingress

The web server runs as a Deployment, because it holds no state, no secrets and no database, so more
than one replica can serve. It reaches nixie's API by the Service's short name,
`http://<service>:<port>`, never the full `<service>.<namespace>.svc.cluster.local` name, so it
works under a custom cluster domain. The short name resolves only inside the Service's own
namespace, so the web server runs in nixie's namespace. One ingress serves both on one host name: a
path rule sends `/rpc` to nixie and the default rule sends every other path to the web server, so
the browser's session cookie reaches both on one origin. The ingress terminates HTTPS with the
certificate in a TLS Secret that the deployment provides.

## The Pulumi component

A deployment that runs Pulumi takes nixie's pod from the Pulumi component in `deploy/pulumi-k8s/`
instead of a copy of the manifests. Each nixie release publishes the component to npm as
`@heynixie/pulumi-k8s` at the release's version, so a deployment takes a change to the shape with a
version bump, as [the release pipeline](release-pipeline.md#the-main-run-and-the-release-jobs)
describes. The component registers nixie's StatefulSet, its Service, the configuration ConfigMap,
the Secret of the secrets file and its age key, and the Secret of the definitions deploy key. It
registers the web server's Deployment and Service beside them, and the web Deployment rolls out
after the StatefulSet, so a first deploy starts the API before the client that calls it. Its pod
differs from the manifests' pod in one way: a git-sync container beside nixie keeps the definitions
checked out from a repo on GitHub, which the deployment names with its ref and its read-only deploy
key. The git-sync container retries a failed fetch in place instead of crash-looping, serves its
metrics on the `git-sync` port, 8081, and turns ready once its first sync succeeds, when `/` on that
port stops answering 503.

A deployment that sets a backup gets a CronJob that runs the backup job in the release's
`nixie-backup` image, pinned by its tag and digest, with the backup repositories and their passwords
from a Secret of a fixed name. The job's container mounts only the staging folder of nixie's data
volume. An init container that holds no secret mounts the whole volume and creates that folder
first, because the kubelet creates a missing subpath owned by root. The job runs as nixie's user, so
a restore leaves files nixie can open. The job's pod has a required pod affinity to nixie's pod on
the `kubernetes.io/hostname` key, so on a cluster of several nodes it runs on the node that holds
the `ReadWriteOnce` volume. Without it the pod stays pending, and the CronJob's `Forbid` concurrency
policy then blocks every later run. The Secret holds no deployment key, and nixie's pod mounts none
of the backup Secret. A deployment may name its own image, or a backup script that replaces the job
and that runs from a ConfigMap of a fixed name, because a restore Job outside the component mounts
both by name.

Pass the component the namespace, the images, the configuration text, the encrypted secrets file,
the age key, the volume's storage class and the backup's schedule. Its `src/types.ts` has the type
of each. Keep the namespace, its network policies, the image pull Secret and the ingress in the
deployment's own program, because each depends on the cluster, the registry or the host name.

Pass something nixie needs first, such as a storage class that the deployment creates, in
`dependsOn`, which takes the same value as Pulumi's own `dependsOn` option. Every resource the
component registers waits for it, as well as for the waits the component sets itself: the web client
waits for nixie, and the backup job waits for its Secret, for nixie and, when you set a script, for
its ConfigMap. With no `dependsOn`, each resource waits only for the component's own.

Each resource the component registers keeps a fixed Pulumi resource name, the name in its URN, and
an alias to the stack as its parent. A stack that registered the same resources at its top level
therefore moves onto the component with no replacement, and the StatefulSet keeps its volume. The
configuration ConfigMap and the Secrets other than the backup Secret take a Kubernetes name that
Pulumi generates, so a change to one replaces it and rolls the StatefulSet, and nixie reads the
change at its next start.

### The component's config

`args.config` is the text of nixie's `config.yaml`, which the component passes through unread.
[Deployment configuration](./configuration.md) describes the file, and the
[Kubernetes guide](../../guides/kubernetes.md) walks through the secrets and keys. A feature is on
only when its section is in that text. To turn on the computer, the code tool, Google, devices and
the MCP proxy, add the sections `computer`, `code`, `google`, `devices` and `mcp`, each empty as
`{}`. A deployment with no `mcp` section turns MCP off. A deployment with no `coding` section turns
coding off, so keep the `coding` section of a deployment that runs coding sessions, and keep its
gateway token in the secrets file's `connector_credentials`. Keep your `voice` section as it is,
because calls stay on through it and it needs a `provider` and a `credential`. Bump to a release
that reads a section first, because an older release may refuse a file with a section it doesn't
know.

## Images

Each manifest pins its image by the release's version tag and the image's digest, so the cluster
runs exactly the digest the release published while the tag shows a reader which release it is. The
reference manifests pin nixie and web, and run no backup. An upgrade changes their digests in one
pull request in the deployment repo, and the [upgrade runbook](../../runbooks/upgrades.md) gives the
steps. Only the [Pulumi component](#the-pulumi-component) and the
[Compose recipe](../../guides/compose.md) run the backup job.
