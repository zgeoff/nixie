# Deployment

Someone who runs nixie installs it from published images, either with Compose on one host or with a
Pulumi component on Kubernetes. Both run the same image with the same settings. Each keeps one
writer on one data folder, serves the web app and the API from one address, and upgrades by moving
to the next release.

## Behaviours

| What v1 does                                                                                                      | v2      | Reason for a change                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Publishes images tagged by version and digest, from the commit that CI tested                                     | kept    |                                                                                                                                           |
| Refuses to move an image tag to another digest                                                                    | kept    |                                                                                                                                           |
| Attests each image                                                                                                | dropped | It comes back when someone other than the person who runs nixie needs to check where an image came from                                   |
| Publishes the API contract and the Pulumi component to npm                                                        | kept    |                                                                                                                                           |
| Runs by Compose, behind one Caddy origin                                                                          | kept    |                                                                                                                                           |
| Runs by a Pulumi component: one replica, a volume claim, a backup job                                             | kept    |                                                                                                                                           |
| Ships plain Kubernetes manifests                                                                                  | dropped | The component covers Kubernetes                                                                                                           |
| Has a separate web server image                                                                                   | changed | nixie serves the web app's build itself, so one address needs no second server                                                            |
| Runs a model gateway beside nixie                                                                                 | dropped | nixie holds each provider's credential, and adds it as a request leaves                                                                   |
| Syncs definitions from a Git repository                                                                           | dropped | Rules, skills and prompts live in nixie, with their versions                                                                              |
| Reads `config.yaml`                                                                                               | changed | Settings are `NIXIE_*` variables, and nixie refuses an unknown one                                                                        |
| Decrypts one secrets file with SOPS at start                                                                      | changed | Each secret is a mounted file, and the deployment chooses how to encrypt it at rest. Other keys are pasted in the app and sealed by nixie |
| Turns each optional feature on in the config                                                                      | changed | [0057](../../decisions/0057-every-optional-feature-has-a-switch.md): the distribution is the switch                                       |
| Holds a lock, so a second writer on a data folder fails to start                                                  | kept    |                                                                                                                                           |
| Refuses to start on a network filesystem, or beside an interrupted restore                                        | kept    |                                                                                                                                           |
| Gives the data folder to nixie's own user, and makes the folder that the backup job mounts                        | kept    | A setup step in each recipe                                                                                                               |
| Stops within 45 seconds, and lets each step under way commit                                                      | kept    | nixie waits 30 seconds for them                                                                                                           |
| Tells the assistant when nixie was off for longer than a set time, 10 minutes by default                          | kept    |                                                                                                                                           |
| Names each migration and each changed setting in the release notes, and tags the sandbox images before nixie's    | kept    | The notes also say when the upgrade copy is the only way back. A release never points at an image that is missing                         |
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
  setup: # makes /data/files and /data/backup, owned by nixie's own user, then exits
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
  nixie:
    image: ghcr.io/zgeoff/nixie:<version>@<digest>
    environment:
      NIXIE_ORIGIN: https://nixie.example.com # the address a browser opens
      NIXIE_LISTEN: 0.0.0.0 # refused without an origin
      NIXIE_FILES_DIR: /data/files
      NIXIE_BACKUP_DIR: /data/backup
    volumes: [data:/data, ./root-key:/run/secrets/nixie-root-key:ro]
    read_only: true
    restart: unless-stopped # nixie exits when its store's thread ends
    stop_grace_period: 45s
    healthcheck: { test: [CMD, nixie, health, --live] }
  backup: # runs nixie-backup run, every five minutes
    image: ghcr.io/zgeoff/nixie-backup:<version>@<digest>
    env_file: backup.env # the storage's credentials, which nixie refuses to hold
    volumes:
      - { type: volume, source: data, target: /backup, volume: { subpath: backup } }
      - { type: volume, source: data, target: /files, read_only: true, volume: { subpath: files } }
  proxy:
    image: caddy
```

```ts
// The Pulumi component. Its pod sets enableServiceLinks: false, and a grace period of 45 seconds.
const nixie = createNixie('nixie', {
  namespace,
  image, // by tag and digest
  origin: 'https://nixie.example.com',
  rootKey, // a secret input, mounted as a file
  storageClassName, // a local filesystem
  settings: { NIXIE_OWNER_ZONE: 'Europe/Lisbon' },
  secretFiles: { NIXIE_IMPD_TOKEN_PATH: impdToken },
  backup: { environment, schedule: '*/5 * * * *' },
});
```

```text
nixie install        makes a new store, once
nixie start          opens a store, and refuses an empty folder
nixie enrol-code     prints a code that signs a browser in, and can add a passkey there
nixie stage-backup   asks for a backup now
nixie backup, nixie restore, nixie export, nixie health, nixie check-encoder
```

- Installing is a step of its own in both recipes. When a volume goes missing, `nixie start`
  refuses, and never comes up as an empty nixie. In Compose the person who deploys runs it once. The
  component runs it as a job that belongs to the volume claim, so only a new claim runs it again.
- A liveness probe asks `/health/live`, and a readiness probe `/health/ready`. A long upgrade is
  live and not ready, so nothing restarts nixie in the middle of one.
- The proxy passes requests that upgrade to a socket, and logs no ticket or code from an address.
- The proxy speaks HTTP/2 to the browser. Without it a browser opens six connections to one address,
  and each nixie window on screen holds one, so a few windows would block the rest.
- The files folder and the backup folder sit side by side, because nixie refuses one inside the
  other.
- The release check starts both recipes on the images it is about to publish, and signs a browser
  in. It also puts back the copy from before an upgrade that was refused, with the older image.
- Before a release, a person runs the
  [tests on a real sandbox host](../../runbooks/imp-isolation-tests.md), because CI has no such
  host. CI runs the search encoder's own tests on the model files inside the image it built.

**An upgrade that is refused.** The new release copies the store, changes it, then meets an event it
can't read. It logs the way back and exits, and the recipe starts it again, with the same answer and
the same copy. The person runs `nixie restore --from <copy>` with the new image, then goes back to
the old one. It starts as it was: nobody is signed out, and nothing waits for a yes.

## Core designs it uses

- [Starting, stopping and settings](../core/starting.md): the settings, the refusals and the stop.
- [Putting a distribution together](../core/distribution.md): the images run its commands.
- [Web server](../core/web-server.md): the address, the one origin and connections behind a proxy.
- [Health and logs](../core/health-and-logs.md): both probes, and the exit when the store's thread
  ends.
- [Backup and restore](../core/backup-and-health.md): the shared folder, and the job's own settings.
- [Stored shapes](../core/stored-shapes.md): an older store opens, or its copy is the way back.
