# Deployment

Run one Bun server on one host with a persistent data directory so the database and its record of
background work survive a container replacement. The Bun server keeps the deployment's state and
runs its background work. You can replace the web server independently because it reaches the state
through the API. The Bun server sends sandbox work to a runtime outside the application stack.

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

Serve the web app and the API from the same origin so the browser can use one session for both. See
[API](../channels/api.md) for request authentication. The daemon impd runs the microVMs that host
the assistant's work. See [Sandboxes](../connectors/sandboxes.md) for the guest boundary.

Before you change server startup or shutdown, health probes, container layout, or deployment
configuration, read the matching section. Trace the affected behavior in the code and check how the
Compose and Kubernetes recipes use it.

## Server process

Run one writer per data directory. The writer locks the directory before opening the database, so a
second writer for that directory fails to start and a replacement can take the lock after a crash.
Use a local filesystem. The writer refuses known network filesystems because the lock cannot
coordinate writers on different hosts. It also refuses an interrupted restore because the files can
come from different backups. See [Database](../core/database.md) for the files a deployment must
keep together.

Open the HTTP listener after migrations and the database integrity check. The server can then answer
health probes while it waits for the first definitions or for impd to register the guest images.
Declare a required part when startup must wait for it. The graph rejects missing required parts and
cycles in `needs`. Make core parts tolerate the absence of optional features because startup omits
parts of features that are off. Keep the restart sweep ahead of the runners so they account for work
left by the previous process before they take more.

The server handles `SIGTERM` and `SIGINT` itself. Give the server enough time to stop the runners
before it closes the writer so work in flight can commit. Host commands such as `nixie enrol-code`
reach the running server over a Unix socket in the data directory. Use the server's data directory
for those commands because the server performs the writes.

## Container health

The server's `/health/live` checks that the process can query its database. Its `/health/ready`
returns HTTP 503 if the database integrity check or the definitions report fails. If both pass but a
dependency check fails, `/health/ready` returns HTTP 200 with `degraded`, so requests can still
reach the server. Keep slow checks such as impd and disk status off the request path. The probe
reads their last reports from memory.

In Compose, start the web service only after the server's `nixie health` check confirms `ready`.
Kubernetes uses the HTTP status, so `degraded` passes its probe. The web container's liveness check
is local. Its Kubernetes readiness check calls the private API through `NIXIE_API_URL` and accepts a
typed authentication refusal as proof that the API responds as specified.

## Compose and Kubernetes

The server and web images run as non-root users. Keep the server's data mount and both containers'
scratch mounts writable when the root filesystems are read-only. Keep the database and nixie's
secrets out of the web container. In the server image's sandbox manifest, list the guest images
available for registration with impd. The server refuses to start if the manifest omits an image
required by a planned part, a model role or a selectable model. The renderer's image is optional.
Guest tool calls return over connections the server opens to impd, so you can deploy without
publishing a tool port.

In Compose, a one-shot setup container sets ownership on the data volume and copies the encrypted
secrets file and its age key into a restricted volume. Start the server only after setup succeeds so
its non-root user can read those copies. Publish only Caddy's port. Compose binds it to loopback by
default. Use an upstream proxy to terminate HTTPS. Preserve the forwarded scheme and host for the
URLs nixie gives the browser. Keep the watch and device-image tickets out of proxy logs because
those tickets grant access. Caddy sends health and API requests to nixie.

In both Kubernetes recipes, keep the server in a one-replica StatefulSet so the replacement pod uses
the same claim after the old pod stops. Choose storage that mounts as a local filesystem. The web
server runs in a separate Deployment and reaches nixie through its Service. Use the Ingress in the
reference manifests to terminate HTTPS and send `/rpc` to nixie. If you use the Pulumi component,
configure ingress yourself. In the reference manifests, mount definition files individually because
the path source skips symlinks whose targets stay inside the definitions root. Pulumi runs git-sync
beside the server. Point the server at the active checkout symlink that git-sync swaps after
completing the checkout. Keep the backup job's credentials in its own container. See
[Backups](./backups.md) for how the job shares storage with the server.

## Deployment configuration

The server reads YAML at startup from the default config file unless you pass another path with
`--config`. Restart the server to apply edits. In Pulumi, keep the generated ConfigMap and Secret
names in the pod template. When a name changes, Kubernetes replaces the pod and the server reads the
updated files. You can change definition sources separately. See
[Definitions](../core/definitions.md).

Keep the editor schema strict. At startup, nixie strips unrecognized keys, including nested keys,
from otherwise valid config and reports them when warnings are enabled. It refuses malformed YAML,
invalid values and missing dependencies between settings. Nixie can still recognize a retired key
and refuse it, as with top-level `gmail`. Validate the Compose recipe against the pinned release's
schema because a section that passes validation in the source tree can still fail the recipe check.

Deploy the encrypted secrets file separately from the YAML settings. In the recipes, set
`SOPS_AGE_KEY_FILE` to the mounted age identity that SOPS uses at startup. The server refuses to
start if decryption fails or the secret data is invalid. It keeps the decrypted file in memory. For
the imp adapter, put the daemon's address in the config and its token in the secrets file. Use
references for credentials in the config. See [Credentials](../connectors/credentials.md) for how
the server resolves them and [Feature switches](./feature-switches.md) for what the server starts
when a section is present.
