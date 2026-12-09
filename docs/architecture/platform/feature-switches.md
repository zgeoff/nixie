# Feature switches

The deployment config decides which optional features nixie starts. Nixie can start without the
services an off feature needs, and the assistant works with the tools that are still available. The
web client learns which features are on from the server. Stored work and data can outlive the
switch.

```mermaid
flowchart TD
    Config[Deployment config] --> Features[Features that are on]
    Features --> Plan[Startup plan]
    Plan --> Images[Sandbox images]
    Plan --> Parts[Server parts]
    Features --> API[API feature list]
    API --> Web[Web client]
```

A server part is a unit of startup work with declared dependencies, such as a service or a
background worker. A core part has no feature switch.

[Deployment](./deployment.md) describes where the config comes from.
[Code layout](../code-layout.md) describes the package boundaries that put optional services behind
the server's wiring.

## The switch

The server enables a feature when its section is present and non-null in the validated config, even
if the section is empty. To turn a feature off, omit its section and restart with its dependents
off. `images: null` turns images off too. The API reports `spend` for `spendStop`. Without
`spendStop`, the server requires local prices for profiles used by tasks, workers or selectable
models, and refuses Codex profiles that use ChatGPT sign-in because they need the gateway's logins.

The planner in `apps/server/src/part/` leaves out parts whose feature is off. Declare a hard
dependency on another feature in `requires` and name the part in `needs`. The planner refuses a
selected part if the dependency lacks that declaration or the required feature is off. The config
validator also enforces the vault's dependency on the computer and the wallet's dependency on both.

The planner refuses a core part that names an optional part in `needs`. Declare it in `uses` and
read it with `find` when the caller needs it. A part that was left out and a part that has yet to
start both read as `null`. A `uses` entry gives permission to look for the part without making it
start first. For planned parts, the graph rejects undeclared reads, unknown dependency names and
cycles in hard dependencies.

## Live work

The server and `nixie sandbox-manifest --needed` use the same part filter. An image needed by an
enabled part or a configured model profile can still block startup if the manifest lacks it. A part
left out of the plan contributes neither required nor optional images. The readiness endpoint uses
sandbox host and image reports for its dependency check.

Gate live contributions to shared registries as well as startup parts. The server fills lists in
`apps/server/src/feature/` before opening the log and registers live record topics before starting
the parts. Omitting a tool still leaves a trace if a prompt group advertises it or an inbox kind
delivers its notices. Background work needs the same care. With Google off, a stored connection
starts no Gmail poll, and the shared wake flush skips its held matches when waking tasks.

## Callers

The session API publishes enabled feature names in `nixie.read`. The web client uses that list to
hide navigation entries and explain the switch on pages that read it. The client’s list check
defaults to on until the list arrives, so keep the refusal in the server even when the client hides
the entry.

The router in `modules/api/` keeps the typed procedures mounted. It guards feature operations or
mounts handlers that refuse without the feature. The session API returns `FEATURE_OFF` as HTTP `409`
with the feature name. The host MCP and spending procedures omit the name. Check shared endpoints
and streams too. A vault passkey challenge needs the vault, and a device stream needs the devices
part. With devices off, a fresh claim on a device enrolment code gets `ENROLMENT_CODE_INVALID` and a
frame request falls through to the API checks. With listen off, the conversation send’s audio check
rejects audio with `AUDIO_REFUSED`.

## Stored work

Switching images off leaves generated images in storage, so they can return to the gallery when
images are on again. The action runner holds queued Gmail sends while Google is off so a missing
connector does not fail them. The computer skips recovery of an open take-over or handover ask, and
the task runners leave call and coding tasks unclaimed when their features are off. The shared
restart sweep still handles interrupted action attempts. See [actions](../core/actions.md) for how
it settles them.

Keep the readers that stored records still need. MCP proposal kinds stay registered so the
[event log](../core/event-log.md) can rebuild old proposals, and the code tool's card reader still
renders stored proposals while the tool is off. MCP's folder stays reserved for
[definitions](../core/definitions.md) while its loader is absent. The API still guards revocation of
passkeys that hold vault lock copies or keys for entries that have yet to be forgotten. With vault
on and wallet off, the vault can list stored cards and refuses card updates. Card budget names stay
reserved, so a rule that names one cannot use it as an ordinary budget while the wallet is off.

The core erasure runner can finish [forgets](../core/forgetting.md) of stored images, texts and code
sandboxes. A pending Google connection forget needs the connection service back to finish. A vault
forget that needs to clear a site's browser storage stays open until the vault can clear it.
