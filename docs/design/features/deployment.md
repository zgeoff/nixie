# Deployment

Someone who runs nixie installs it from published images, either with Compose on one host or with a
Pulumi component on Kubernetes. Both run the same image with the same settings. Each keeps one
writer on one data folder, serves the web app and the API from one address, and upgrades by moving
to the next release.

## Behaviours

| What v1 does                                                                                                      | v2      | Reason for a change                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Publishes images tagged by version and digest, from the commit that CI tested                                     | kept    |                                                                                                                                           |
| Attests each image, and refuses to move a tag to another digest                                                   | kept    |                                                                                                                                           |
| Publishes the API contract and the Pulumi component to npm                                                        | kept    |                                                                                                                                           |
| Runs by Compose, behind one Caddy origin                                                                          | kept    |                                                                                                                                           |
| Runs by a Pulumi component: one replica, a volume claim, a backup job                                             | kept    |                                                                                                                                           |
| Ships plain Kubernetes manifests                                                                                  | dropped | The component covers Kubernetes                                                                                                           |
| Has a separate web server image                                                                                   | changed | nixie serves the web app's build itself, so one address needs no second server                                                            |
| Runs a model gateway beside nixie                                                                                 | dropped | nixie holds each provider's credential, and adds it as a request leaves                                                                   |
| Syncs definitions from a Git repository                                                                           | dropped | Rules, skills and prompts live in nixie, with their versions                                                                              |
| Reads `config.yaml`, and warns about a key it does not know                                                       | changed | Settings are `NIXIE_*` variables. nixie refuses an unknown one, because a mistyped `NIXIE_EGRESS_DENY` would leave an address open        |
| Decrypts one secrets file with SOPS at start                                                                      | changed | Each secret is a mounted file, and the deployment chooses how to encrypt it at rest. Other keys are pasted in the app and sealed by nixie |
| Turns each optional feature on in the config                                                                      | changed | [0057](../../decisions/0057-every-optional-feature-has-a-switch.md): the distribution is the switch                                       |
| Holds a lock, so a second writer on a data folder fails to start                                                  | kept    |                                                                                                                                           |
| Refuses to start on a network filesystem, or beside an interrupted restore                                        | kept    |                                                                                                                                           |
| Gives the data folder to nixie's own user, and makes the folder that the backup job mounts                        | kept    | A setup step in each recipe                                                                                                               |
| Stops within 45 seconds, and lets each step under way commit                                                      | kept    |                                                                                                                                           |
| Tells the assistant when nixie was off for longer than a set time, 10 minutes by default                          | kept    |                                                                                                                                           |
| Keeps the data of a feature that is turned off, and holds its queued work                                         | kept    | The same holds for a feature that a distribution leaves out                                                                               |
| Checks the sandbox images it needs against the release's list                                                     | kept    |                                                                                                                                           |
| Has a setting for the log level                                                                                   | kept    |                                                                                                                                           |
| Copies the database before an upgrade, and refuses a store that is too new                                        | kept    |                                                                                                                                           |
| Lets the previous release open a store that a newer one upgraded, when the change allows it, and tests that in CI | dropped | An older release refuses a newer store. The copy from before the upgrade is the way back, and CI tests that a restore accepts it          |
| Prints a host command for nearly everything, such as `task-stop`                                                  | dropped | The commands that run the machine stay, and a page or the assistant does the rest                                                         |

## In code

```yaml
# compose.yaml, shortened. The proxy ends HTTPS, or sits behind a proxy that does.
services:
  setup: # owns /data as nixie's user and makes /data/backup, then exits
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
  nixie:
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
    environment:
      NIXIE_ORIGIN: https://nixie.example.com # NEW: the address a browser opens
      NIXIE_LISTEN: 0.0.0.0:8080 # NEW: loopback when unset
      NIXIE_BACKUP_DIR: /data/backup # NEW: where backup sets wait for the job
    volumes: [data:/data, ./root-key:/run/secrets/nixie-root-key:ro]
    read_only: true
    healthcheck: { test: [CMD, nixie, health, --live] } # NEW
  backup:
    image: ghcr.io/zgeoff/nixie-backup:<version>@<digest>
    volumes: [{ type: volume, source: data, target: /backup, volume: { subpath: backup } }]
  proxy:
    image: caddy
```

```ts
// The Pulumi component.
const nixie = createNixie('nixie', {
  namespace,
  image, // by tag and digest
  origin: 'https://nixie.example.com',
  rootKey, // a secret input, mounted as a file
  storageClassName, // a local filesystem
  settings: { NIXIE_OWNER_ZONE: 'Australia/Hobart' },
  secretFiles: { NIXIE_IMPD_TOKEN_PATH: impdToken },
  backup: { environment, schedule: '*/5 * * * *' },
});
```

```text
nixie install      makes a new store, once
nixie start        opens a store, and refuses an empty folder
nixie enrol-code   prints a code that signs a browser in, and can add a passkey there
nixie backup, nixie restore, nixie export, nixie health, nixie check-encoder
```

- Installing is a step of its own in both recipes. When a volume goes missing, `nixie start`
  refuses, and never comes up as an empty nixie. In Compose the person who deploys runs it once. The
  component runs it as a job that belongs to the volume claim, so a new claim is the only thing that
  runs it again.
- nixie listens beyond loopback only when `NIXIE_ORIGIN` is set. It then refuses a request for any
  other origin.
- The proxy passes requests that upgrade to a socket, and logs no ticket or code from an address.
- nixie stops within the recipe's grace period: it takes no new work, lets each running step commit,
  then closes the store.
- The release check starts both recipes on the images it is about to publish, and signs a browser
  in.

## Needs from the core

- **Web server:** listen on an address that the deployment gives, with one allowed origin, and hold
  live connections open behind a proxy.
- **Web server:** passkeys, the browser lock and a limit on how often a wrong token is recorded come
  before any address beyond loopback.
- **Start:** refuse a `NIXIE_*` variable that no setting names, and say which one.
- **Host socket:** a `health` call.
- **Event log:** a store from an earlier release opens in a later one, whatever a feature changed in
  the shape of its events.
- **Event log:** a distribution that leaves a feature out can still forget. The log refuses an
  erasure when a projection that read those events is not installed.
