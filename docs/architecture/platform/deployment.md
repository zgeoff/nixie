# Deployment

One Bun server owns a nixie deployment's state and runs its background work. Keep that server on one
host with a persistent data directory so its database and the work it records survive a container
replacement. The web server can be replaced independently because it reaches the state through the
API. The server sends sandbox work to a runtime outside the application stack.

```mermaid
flowchart LR
    Browser --> Origin["HTTPS origin"]
    Origin -->|Pages and assets| Web["Web server"]
    Origin -->|API| Server["nixie server"]
    Web -->|Private API| Server
    Server --> Data[("Persistent data directory")]
    Server -->|Outbound connection| Impd["impd"]
    Impd --> Guests["Sandbox guests"]
```

An origin is the address the browser uses for both the web app and the API, so the browser can use
the same session for both. See [API](../channels/api.md) for request authentication. The daemon impd
runs the microVMs that host the assistant's work. See [Sandboxes](../connectors/sandboxes.md) for
the guest boundary.

## Server process

Run one writer per data directory. The writer in `modules/log/src/writer/` locks the directory
before opening the database, so a second writer for that directory fails to start and a replacement
can take the lock after a crash. Use a local filesystem. The writer refuses known network
filesystems because the lock cannot coordinate writers on different hosts. It also refuses an
interrupted restore because the files can come from different backups. See
[Database](../core/database.md) for the files a deployment must keep together.

The startup code in `apps/server/src/server/` and `apps/server/src/part/` opens the HTTP listener
after migrations and the database integrity check. An open port can serve health probes while
startup waits for the first definitions or for impd to register the guest images. Declare a required
part when startup must wait for it. The graph rejects missing required parts and cycles in `needs`.
Make core parts tolerate the absence of optional features, because startup omits parts of features
that are off. Keep the restart sweep ahead of the runners so they account for work left by the
previous process before they take more.

The server handles `SIGTERM` and `SIGINT` itself. Give it enough time to stop the runners before it
closes the writer, so work in flight has time to commit. Host commands such as `nixie enrol-code`
reach the running server over a Unix socket in the data directory. They can share that directory
with the server because the server performs the writes.

## Container health

The server's `/health/live` checks that the process can query its database. Its `/health/ready`
returns HTTP 503 if the database integrity check or the definitions report fails. A failed
dependency check returns HTTP 200 with `degraded` when those readiness checks pass, so the
deployment can still route to the server. Keep slow checks such as impd and disk status off the
request path. The probe reads their last reports from memory.

In Compose, the server image's `nixie health` check requires the report to say `ready` before the
web service starts. Kubernetes uses the HTTP status, so `degraded` passes its probe. The web
container's liveness check is local. Its Kubernetes readiness check calls the private API through
`NIXIE_API_URL` and accepts a typed authentication refusal as proof that the API answers its
contract.

## Compose and Kubernetes

The server and web images in `apps/server/` and `apps/web/` run as non-root users. Keep the server's
data mount and both containers' scratch mounts writable when the root filesystems are read-only.
Keep the database and nixie's secrets out of the web container. The server image ships a sandbox
manifest that lists guest images available for registration with impd. Startup refuses a manifest
missing an image required by a planned part, a model role or a selectable model. The renderer's
image is optional. Guest tool calls return over connections the server opens to impd, so the
deployment needs no published tool port.

In `deploy/compose/`, a one-shot setup container sets ownership on the data volume and copies the
encrypted secrets file and its age key into a restricted volume. The server waits for setup to
succeed so its non-root user can read those copies. Caddy alone publishes a port, on loopback by
default. Use an upstream proxy to terminate HTTPS. Preserve the forwarded scheme and host for the
URLs nixie gives the browser. Keep the watch and device-image tickets out of proxy logs because
those tickets grant access. Caddy sends health and API requests to nixie.

Both Kubernetes recipes keep the server in a one-replica StatefulSet so its replacement uses the
same claim after the old pod stops. Choose storage that mounts as a local filesystem. The web server
runs in a separate Deployment and reaches nixie through its Service. The reference manifests in
`deploy/kubernetes/` supply an Ingress that terminates HTTPS and sends `/rpc` to nixie. The Pulumi
component in `deploy/pulumi-k8s/` leaves ingress to the caller. The reference manifests mount
definition files individually because the path source skips symlinks whose targets stay inside the
definitions root. Pulumi runs git-sync beside the server. Point the server at the `current` link
that git-sync swaps after the checkout is complete. Keep the backup job's credentials in its own
container. See [Backups](./backups.md) for how the job shares storage with the server.

## Deployment configuration

The server reads YAML at startup from `/etc/nixie/config.yaml` unless `--config` selects another
file. Restart the server to apply edits. Pulumi puts the generated ConfigMap and Secret names in the
pod template so a name change replaces the pod and the server reads the updated files. Definition
sources can change independently of that process. See [Definitions](../core/definitions.md).

Keep the editor schema strict. At startup, nixie uses the loader in `apps/server/src/deployment/` to
strip unrecognized keys, including nested keys, from otherwise valid config and reports them when
warnings are enabled. It refuses malformed YAML, invalid values and missing dependencies between
settings. A retired key can still be recognized and refused, as with top-level `gmail`. The Compose
recipe check uses the pinned release's schema, so a section that passes validation in the source
tree can still fail the recipe check.

Deploy the encrypted secrets file separately from the YAML settings. The server invokes SOPS at
startup, with the mounted age identity selected by `SOPS_AGE_KEY_FILE` in the recipes. It refuses a
decryption failure or invalid secret data and keeps the decrypted file in memory. The imp adapter
needs both the daemon's address in the config and its token in the secrets file. Use references for
credentials in the config. See [Credentials](../connectors/credentials.md) for how the server
resolves them and [Feature switches](./feature-switches.md) for what the server starts when a
section is present.
