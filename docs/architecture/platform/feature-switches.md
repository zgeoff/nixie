# Feature switches

A deployment turns each optional feature on by putting the feature's section in its config, and off
by leaving the section out. nixie reads the switches once, as the server starts, so a change takes
effect at the next start. Switching a feature off leaves its parts out of the start, offers the
assistant none of its tools, answers its API calls with `FEATURE_OFF` and hides its pages, and
deletes none of its records, rows, keys or sandboxes. Work that the feature left unfinished waits,
fails or finishes, depending on the core part that meets it.

```mermaid
flowchart LR
  config[deployment config] --> list[feature list]
  config --> fills[lists filled at start]
  list --> plan[part plan]
  list --> topics[record topics]
  list --> api[API and nixie.read]
  plan --> images[image needs]
  api --> client[web client pages]
```

A feature is one of the IDs that the API contract lists, such as `google`, `mcp` or `wallet`. A part
is one named step of the server's start, which declares the parts it reads and, for a feature's own
part, the feature it belongs to. A part with no feature is a core part, and the plan never leaves it
out. The part plan is the server's list of parts to start, worked out from the feature list before
any part runs.

[Deployment](./deployment.md) owns the config file and how the server process starts.
[The code layout](../code-layout.md) owns the rules for feature names in core code, and the part and
list rules that the sections below build on.
[Decision 0057](../../decisions/0057-every-optional-feature-has-a-switch.md) gives the reasons for
the switches and names the parts that stay core.

## The switch

A feature is on when its config section is present. The `images` feature is the one exception: the
config schema fills a missing `images` section with null, so images are on only when the section
holds a value, and an explicit `images: null` leaves them off. The `spend` feature's section is
named `spendStop`.

The part plan, the record topics and the API read one feature list, and many other readers test a
config section directly. Give every reader the list's rule, because a reader that disagrees with the
list leaves the feature half on.

Some features need another. The vault needs the computer, and the wallet needs the vault and the
computer. The config schema refuses a config that breaks this, and the part plan refuses again when
a part it keeps requires a feature that is off, so a server never starts a feature part whose
prerequisite is missing.

The spend feature links nixie to the model gateway's control port, so switching it off changes core
behaviour too. Without the `spendStop` section, turns still run and a task counts its dollars by
each model profile's prices, so the config must price each profile that a task, a worker or a
selectable model runs on. The config schema also refuses a Codex profile that signs in with a
ChatGPT login, because the server reaches those logins through the gateway.
[The model gateway](../policy/model-gateway.md) and [spending](../policy/spending.md) own the rest.

## The part plan

The part plan leaves out every part whose feature is off, and starts each of the rest after the
parts it must have. [The composition root](../code-layout.md#the-composition-root) owns the rules
the plan checks.

A part may also read a part only when it is there. A lookup of such a part returns nothing both for
a part the plan left out and for one that has not started yet, so a core part handles the two alike.
When the result must include a part that may start later, make the lookup when the result is needed,
as the API's context does, not once at start.

The planned parts decide which sandbox images the deployment needs, beside the images of the model
profiles that a role resolves to or a selectable model names, so a manifest may leave out the image
of a feature that is off. nixie refuses to start without an image that a planned part requires, and
starts without an optional one, such as the device page's renderer.

## Lists that features fill

Several core modules keep a list that features add entries to, such as the inbox kinds a task reads
or the readers that add a feature's fields to an approval card. [The code layout](../code-layout.md)
owns when the server fills each list.

Most lists leave out an off feature's entries. These keep an entry while its feature is off, because
stored data names it and must still parse, fold or show:

- coding's rule context, policy decision context and sandbox kind, which a stored decision, a rules
  file or a sandbox spec may name;
- the MCP proposal kind, so a rebuild of the proposals table folds the rows an earlier start wrote;
- the code run's card reader, so a stored code run proposal still shows its code on the approval
  card.

The MCP definitions folder stays listed because a manifest may keep a piece of the assistant's
prompt there, though no section reads its files while MCP is off. The card budget prefix stays
listed with the wallet off to keep it reserved, so no other budget ID takes it.

Before you empty a list for an off feature, check whether any stored record, rule, spec or row names
its entries. If one does, keep the entry listed and leave out only the live behaviour.

A task's inbox counts a record of a feature's own kind only while that kind is listed, so with the
feature off a task neither reads nor wakes on it, and a projection rebuild leaves it out of the
counts. A record of a core kind, such as the failed outcome of a feature's action, stays in the
inbox whatever the switches say.

## The API and the web client

The API refuses a feature's calls with `FEATURE_OFF`, naming the feature in the error's data. The
refusal comes from a stand-in procedure that the feature's own replaces when the feature is on, or
from an always-mounted procedure that finds the feature missing, such as a passkey challenge bound
to the vault. Give a new feature call the same refusal either way. The refusal comes after the
caller's session check, so a caller with no session gets `UNAUTHORIZED`. Two places break this:

- The devices stand-in that the device page calls first answers `FEATURE_OFF` with or without a
  session, so a signed-out device page shows the feature-off page in place of an enrolment form that
  no code can fill.
- The host socket's MCP and spend stand-ins have no session to check, and their errors carry no
  feature in the data.

Coding has no procedures of its own, so nothing answers `FEATURE_OFF` for it, and while coding is
off an approval chain names the task that supervises a coding session in place of the session. With
`listen` off, the API refuses a user message that carries audio, because no tool would hear it. With
`devices` off, an enrolment code for a device scope outlives the switch but enrols no new device,
though the same claim of an enrolment that committed before the switch, retried before the code
expires, still gives its device session a fresh token unless the session is revoked.

`nixie.read` reports the features that are on. The web client hides the menu entry of each feature
that is off, and shows a signed-in visitor a feature-off page on a direct visit to the feature's
page. [The web client](../channels/web-client.md) owns how it reads them.

## What an off feature leaves behind

Switching a feature off removes nothing from the log, though a log reset or a forget still removes
the feature's records as it would any other. A live topic tells a client which of its views a record
changes, and the server registers the topics of a feature's record kinds only while the feature is
on, because a feature that is off writes none of its records. The topics of connections, credentials
and sandboxes are registered whatever the switches say. [The event log](../core/event-log.md) owns
records and topics.

The database keeps every feature's tables. Migrations create them whatever the config says, and the
server registers every feature's projection at every start, so the rows stay current with the log
while the feature is off, within the limit that
[Lists that features fill](#lists-that-features-fill) sets. Nothing in the key store depends on the
switches either, so the keys a feature's records sealed text under stay.
[The database](../core/database.md) owns the key store.

Outside the log, each feature leaves its own state:

- A Google connection stays stored with its credentials, and the server sends Google nothing. The
  user can't disconnect it until Google is on, because the connection procedures answer
  `FEATURE_OFF`.
- The computer's desktop sandbox stays, whatever its image, because the sandbox sweep keeps the
  computer's sandboxes. A take-over, in which the user holds the computer's desktop, lives in the
  server's memory. Its records, and those of a request for one, stay open in the log if it was open
  when the server stopped, because the part that reopens the request and ends the cut-short
  take-over starts only with the computer on.
- Vault entries stay in the vault. With the wallet off, the vault refuses every call on a card entry
  except a list. With the vault off, the locked entries and the copies of the lock key stay on disk,
  and a passkey that holds a copy of the lock key, or the key of an entry not forgotten, stays live
  until the vault is on, because nothing runs that could remove a key held under a passkey.
  [Credentials](../connectors/credentials.md) owns the vault.
- Drawn pictures stay unless a forget removes them, and the gallery lists them again once images are
  on.

## Work that waits for the feature

Queued actions of an off feature end two different ways. A queued Google action stays pending with
no attempt, because the action queue holds every Google tool while Google is off, and it gets its
attempt once Google is on only if its deadline, which still runs, has not passed. A queued action of
MCP, the computer, coding, mail, the phone, the vault or the wallet has no connector while its
feature is off, so the next claim fails it as an unknown tool. When that claim runs a pending
recovery check instead, the check finds no connector and asks the user. An attempt already open when
the server stopped is settled at the next start whatever the switches say.
[Actions](../core/actions.md) owns the queue. A call task or a coding task stays unclaimed while its
feature is off, because no runner for it starts.

A wake match waiting in its window on the assistant's own mailbox or on a phone text source stays
held while mail or the phone is off, and can wake its task once the feature is on, unless the task
ended meanwhile, which drops the match. A waiting Gmail match wakes no turn while Google is off.

A spend hold stored in the log holds nothing while spend is off, because only the spend feature
lists its source, so a task that the hold stopped runs as if no hold were stored.

An approval card for an action of an off feature still shows and can be answered. When the switch
removed the feature's card reader, the card falls back to the generic sentence. While Google is off,
an answer that edits a mail is refused, because the editor that applies the edit is not listed, and
an answer that leaves the mail as it is still counts. An approved action then meets the queue rules
above.

## Forgets while a feature is off

The erasure runner's catch-up at start skips an open forget when no part registered the kind of the
forget at the top of its tree, and tries it again at the first start where a part registers that
kind. The server registers most kinds whatever the switches say, so a forget of their data can run
or finish while the feature is off, as long as every kind in its tree is registered and each of its
cleanup steps succeeds. A record forget can target a feature's records, such as a call's speech or a
received mail, and an image or phone text forget that a crash cut short finishes at the next start
that a vault forget doesn't stall, though the API refuses to begin a new image forget while images
are off. A forget of a code run's record destroys the code run's sandbox while the `code` section is
off, because the runner reaches the sandbox through the sandbox adapter, not through the code
feature.

Two forgets wait for their feature:

- A vault entry's forget fails its site-clearing step while the vault is off, because finishing
  would leave the site's cookies in the browser profile. Its kind stays registered, so the catch-up
  retries it, and the server's start stalls there, before later forgets and the turn-input work,
  until the vault is on.
- Only the connections part, which starts with Google on, registers a connection's forget, so one
  that a crash cut short stays open until Google is on.

[Forgetting](../core/forgetting.md) owns the runner and what each forget destroys.

## Proposals while a feature is off

A proposal kind that a feature adds keeps its rows while the feature is off, as
[Lists that features fill](#lists-that-features-fill) says, but the server registers its handler
only while the feature is on. With no handler, the approval list and a read by ID leave the card
out, a withdrawal is refused, and an answer before the lapse time is refused as `NOT_ALLOWED` with
the reason `no_handler`. A lapse needs no handler, because only the proposal's own records hold it:
an answer after the lapse time is refused as `CLOSED`, and the first lapse sweep that reaches the
row closes it with nothing to undo.

A task's stop withdraws the task's memory proposals through memory's own path and every other open
proposal of the task through its handler, and fails when one of those has no handler. The MCP
change, the one proposal kind a feature adds, belongs to no task, so no stop meets it. Give a
feature proposal kind that belongs to a task a handler that the stop reaches whatever the switch
says, or its own withdrawal path that the stop runs, as memory has.

[Approvals](../policy/approvals.md) owns proposals and how the user answers them.
