# Feature switches

Enable optional features in the deployment config. Nixie can start without the services that
disabled features need, and the assistant uses the tools still available. The web client learns
which features are on from the server. Stored work and data can remain after a feature is turned
off.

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

See [deployment](./deployment.md) for where the config comes from and
[code layout](../code-layout.md) for the package boundaries that keep optional services behind the
server's wiring.

Before you add or change a feature switch, trace it from config through startup to callers. Check
what must stop and which stored records must remain usable when the feature is off.

## The switch

Enable a feature with a non-null config section, even an empty one. To disable it, omit the section
and disable any dependent features. Images also accept `images: null`. [Reminders](#reminders) are
the exception. Restart the server after each config change.

The API reports `spend` for `spendStop`. Without `spendStop`, the server requires local prices for
profiles used by tasks or selectable models, and refuses loop profiles that use a ChatGPT plan
because the gateway holds the login.

### Reminders

Set `reminders: null` to disable reminders. Omit it to enable them. While reminders are off, the
assistant has no reminder tools and the user cannot list or cancel reminders. Past notices remain
readable. Scheduled tasks and the conversation clock keep running.

For overdue reminders, nixie checks the last server start at or before the deadline. A snooze moves
that deadline. If reminders were off then, nixie skips missed occurrences and keeps future ones.
Otherwise the usual [catch-up rules](../core/triggers.md#schedule-slots) apply.

### Startup dependencies

```mermaid
flowchart LR
  desktop[Desktop] --> vault[Vault]
  desktop --> wallet[Wallet]
  vault -->|Payment cards| wallet
  vault -->|Account tools| actions[Actions]
  wallet -->|Payment tools| actions
  phone[Phone] -->|Text tools| actions
```

Declare each service your feature needs in `consumes` and each service it supplies in `offers`. For
example, the wallet uses one payment card service for approvals, spending and checkout. In the
standard deployment the vault supplies that service. You can replace the provider without changing
the wallet.

The planner skips disabled parts before it matches providers to consumers. It rejects a missing
required service or two providers of the same service. Use `optional` when the consumer can start
without the service but must wait for it when present.

Use a collection slot when several parts can contribute. Actions wait for every enabled part that
contributes tools to the action slots. With the phone off, actions start without the text tools.
Consumers see contributions in declaration order, even when providers start in a different order.

The server builds the approval readers before the card service starts. Declare the service in the
context part’s `late` list so the context can start without waiting for it. In the wallet’s
`connect` callback, register a reader that looks up the service when the user opens a payment
approval. Looking it up while building the reader would create a cycle because the service needs the
context.

Keep each feature’s projections available while it is off so the server can replay past records. See
[the composition root](../code-layout.md#the-composition-root) for named parts, startup failures and
cleanup.

## Live work

The server and `nixie sandbox-manifest --needed` use the same part filter. Startup can fail if the
manifest lacks an image that an enabled part or a configured model profile needs. The planner
excludes both required and optional images contributed by parts it skips. The readiness endpoint
uses sandbox host and image reports for its dependency check.

Give each server its own tool groups, approval card readers and sources for mail and text wakes.
Sharing these lists would let a second server change the first server's behaviour. Use the same
groups for the conversation prompt and tool search. Keep the reader for stored `code.run` cards even
with code execution off.

When a feature is off, skip its live registrations as well as its startup parts. Register live
record topics before starting the parts. When you omit a tool, check that the prompt no longer lists
it and the inbox no longer delivers its notices. With Google off, nixie skips Gmail polling for
stored connections. When waking tasks, the wake flush skips held matches for those connections.

## Callers

The session API publishes enabled feature names in `nixie.read`. The web client uses that list to
hide navigation entries and explain the switch on pages that read it. Reject calls to disabled
features on the server because the client treats features as on until the list arrives.

The router keeps the typed procedures mounted. When a feature is off, the router refuses its
operations through a guard or a handler. The session API returns `FEATURE_OFF` as HTTP `409` with
the feature name. The host MCP and spending procedures omit the name. Check shared endpoints and
streams too. A vault passkey challenge needs the vault, and a device stream needs the devices part.
With devices off, a fresh claim on a device enrolment code gets `ENROLMENT_CODE_INVALID` and a frame
request falls through to the API checks. With listen off, the server rejects audio sent to a
conversation with `AUDIO_REFUSED`.

## Stored work

Switching images off leaves generated images in storage, so they can return to the gallery when
images are on again. The action runner holds queued Gmail sends while Google is off so a missing
connector does not fail them. With the computer off, nixie skips recovery of any open take-over or
handover request. The task runners leave call and coding tasks unclaimed when their features are
off. The shared restart sweep still handles interrupted action attempts. See
[actions](../core/actions.md) for how it settles them.

Keep the readers that stored records still need. MCP proposal kinds stay registered so the
[event log](../core/event-log.md) can rebuild old proposals, and the code tool's card reader still
renders stored proposals while the tool is off. MCP's folder stays reserved for
[definitions](../core/definitions.md) while its loader is absent. The API still guards revocation of
passkeys that hold vault lock copies or keys for entries that have yet to be forgotten. With vault
on and wallet off, the vault can list stored cards and refuses card updates. Keep card budget names
reserved even when the wallet is off, so rules cannot use them as ordinary budgets.

The core erasure runner can finish [forgets](../core/forgetting.md) of stored images, texts and code
sandboxes. Forgetting a Google connection stays pending until the connection service is back. A
vault forget that must clear a site's browser storage stays open until the vault can clear that
storage.
