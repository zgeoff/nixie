# Feature switches

A deployment turns each optional feature on by putting the feature's section in its config, and off
by leaving the section out. nixie reads the switches once, as the server starts, so a change takes
effect at the next start. Switching a feature off leaves its parts out of the start, offers the
assistant none of its tools, answers its API calls with `FEATURE_OFF` and hides its pages, and
deletes none of its records, rows, keys or sandboxes. Work that the feature left unfinished waits,
fails or still finishes, depending on which core part meets it, as the sections below say.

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
part, the feature it belongs to. A part with no feature is a core part, and it always starts. The
part plan is the server's list of parts to start, worked out from the feature list before any part
runs.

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
a part requires a feature that is off, so a server never starts a feature part whose prerequisite is
missing.

The spend feature is nixie's link to the model gateway's control port, and its absence changes core
behaviour as well as removing pages. Without the `spendStop` section, turns still run, and a task
counts its dollars by each model profile's prices, so the config must give prices for each profile
that a task, a worker or a selectable model runs on. The config schema also refuses a Codex profile
that signs in with a ChatGPT login, because the server reaches those logins through the gateway.
[The model gateway](../policy/model-gateway.md) and [spending](../policy/spending.md) own the rest.

## The part plan

The part plan leaves out every part whose feature is off, and starts the rest in the order that
their needs set. A part's needs are the parts it must have, and its uses are the parts it reads only
when they are there. [The composition root](../code-layout.md#the-composition-root) owns the rules
the plan checks.

A lookup of a used part returns nothing for a part the plan left out, the same as for one that has
not started yet, so a core part handles both the same way. When a lookup's result must include a
part that may start later, make the lookup when the result is needed, as the API's context does, and
not once at start.

The plan also decides which sandbox images the deployment needs, beside the images of the model
profiles that a role resolves to or a selectable model names. nixie refuses to start without an
image that a planned part requires, and starts without an optional one, such as the device page's
renderer. Only the planned parts count, so a manifest may leave out the image of a feature that is
off.

## Lists that features fill

Several core modules keep a list that features add entries to, such as the inbox kinds a task reads,
the tool groups the prompt names, or the readers that add a feature's fields to an approval card.
The server fills most of these lists before any part starts, because the log's projections, the
definitions seed and the first turn read them from the first record. Fill a list that any of those
reads at the same point. A list that only a feature's running service can fill, such as the
computer's guarded tools or the vault's passkey checks, is emptied there and filled as the feature's
part starts.

Most lists leave out an off feature's entries. Some keep an entry while its feature is off, because
stored data names it and must still parse or fold:

- the coding session's rule context, policy decision context and sandbox kind, so a stored decision,
  a rules file or a sandbox spec that names coding still parses;
- the MCP proposal kind, so a rebuild of the proposals table still folds the rows an earlier start
  wrote;
- the MCP definitions folder, because a manifest may keep a piece of the assistant's prompt there,
  though no section reads its files while MCP is off;
- the code run's card reader, so a stored `code.run` proposal still shows the code it would run on
  its approval card when the `code` section leaves the config.

The card budget prefix also stays listed with the wallet off, for another reason: it keeps the
prefix reserved, so no other budget ID takes it.

Before you empty a list for an off feature, check whether any stored record, rule, spec or row names
its entries. If one does, keep the entry listed and leave out only the live behaviour.

A task's inbox counts a record of a feature's own kind only while that kind is listed. With the
feature off, a task neither reads nor wakes on such a record, and a projection rebuild leaves it out
of the inbox counts. A record of a core kind stays in the inbox whatever the switches say, such as
the failed outcome of a feature's action.

## The API and the web client

The API refuses a feature's calls with `FEATURE_OFF`, naming the feature in the error's data. Some
refusals come from stand-in procedures that the server replaces with the feature's own when the
feature is on, and others from procedures that are always mounted and find the feature's part, a
handler or the feature list missing, such as a passkey challenge bound to the vault. Give a new
feature call the same refusal either way. The refusal comes after the caller's session check, so a
caller with no session gets `UNAUTHORIZED`. Two places break this:

- The devices stand-in that the device page calls first answers `FEATURE_OFF` with or without a
  session, so a signed-out device page shows the feature-off page in place of an enrolment form that
  no code can fill.
- The host socket's MCP and spend stand-ins have no session to check, and their errors carry no
  feature in the data.

Coding has no procedures of its own, so nothing answers `FEATURE_OFF` for it. An approval chain
names the task that supervises a coding session in place of the session while coding is off. With
the `listen` feature off, the API refuses a user message that carries audio, because no tool would
hear it. With the `devices` feature off, an enrolment code for a device scope enrols no new device,
though the code outlives the switch. A retry of an enrolment that committed before the switch still
gives its device session a fresh token.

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
[Lists that features fill](#lists-that-features-fill) sets.

Nothing in the key store depends on the switches, so switching a feature off removes none of the
keys that its records sealed text under. [The database](../core/database.md) owns the key store.

Outside the log, each feature leaves its own state:

- A Google connection stays stored with its credentials, and the server sends Google nothing. The
  user can't disconnect it until Google is on, because the connection procedures answer
  `FEATURE_OFF`.
- The computer's desktop sandbox stays, whatever its image, because the sandbox sweep keeps the
  computer's sandboxes. A take-over, in which the user holds the computer's desktop, lives in the
  server's memory, but its records stay open in the log if it was open when the server stopped, and
  so do the records of a request for one, because the part that ends or resumes them starts only
  with the computer on.
- Vault entries stay in the vault. With the wallet off, a card entry stays, and the vault refuses
  every call on it except a list. With the vault off, the locked entries and the copies of the
  vault's lock key stay on disk, and nothing runs that could remove a key held under a passkey. A
  passkey that holds a copy of the lock key, or the key of an entry that is not forgotten, stays
  live until the vault is on. [Credentials](../connectors/credentials.md) owns the vault.
- Drawn pictures stay unless a forget removes them, and the gallery lists them again once images are
  on.

## Work that waits for the feature

Queued actions of an off feature end two different ways. A queued Google action stays pending with
no attempt, because the action queue holds every Google tool while Google is off. Its deadline still
runs, so it gets its attempt once Google is on only if the deadline has not passed. A queued action
of MCP, the computer, coding, mail, the phone, the vault or the wallet has no connector while its
feature is off, so the next claim fails it as an unknown tool. An attempt that was already open when
the server stopped is settled at the next start whatever the switches say.
[Actions](../core/actions.md) owns the queue. A call task or a coding task stays unclaimed while its
feature is off, because no runner for it starts.

A wake match that waits in its window on the assistant's own mailbox or on a phone text source stays
held while mail or the phone is off, and can wake its task once the feature is on. A Gmail match
that waits in its window wakes no turn while Google is off.

A spend hold stored in the log holds nothing while spend is off, because the spend hold source is
not listed, so a task that the hold stopped runs as if no hold were stored.

An approval card for an action of an off feature still shows and can be answered. When the switch
removed the feature's card reader, the card lacks the feature's own fields and falls back to the
generic sentence. An answer that edits a mail is refused while Google is off, because the editor
that applies the edit is not listed, and an answer that leaves the mail as it is still counts. An
approved action then meets the queue rules above.

## Forgets while a feature is off

The erasure runner's catch-up at start skips any open forget whose kind no part registered, and
tries it again at the first start where a part registers that kind. The server registers most kinds
whatever the switches say, so a forget of their data can run or finish while the feature is off, as
long as each of its cleanup steps succeeds:

- A record forget can target a feature's records, such as a call's speech or a received mail, while
  the feature is off.
- A forget of a code run's record destroys the code run's sandbox while the `code` section is off,
  because the runner reaches the sandbox through the sandbox adapter and not through the code
  feature.
- An image forget that a crash cut short finishes at the next start, though the API refuses to begin
  a new one while images are off.
- A phone text forget that a crash cut short finishes at the next start.

Two forgets wait for their feature:

- A vault entry's forget fails its site-clearing step while the vault is off, because finishing
  would leave the site's cookies in the browser profile. Its kind stays registered, so the catch-up
  retries it, and the server's start stalls at the catch-up, before later forgets and the turn-input
  work, until the vault is on.
- A connection's forget is registered only by the connections part, which starts with Google on, so
  one that a crash cut short stays open until Google is on.

[Forgetting](../core/forgetting.md) owns the runner and what each forget destroys.

## Proposals while a feature is off

A proposal kind that a feature adds keeps its rows while the feature is off, as
[Lists that features fill](#lists-that-features-fill) says, but the server registers its handler
only while the feature is on. With no handler, the approval list leaves the card out, an answer
before the lapse time is refused as `NOT_ALLOWED` with the reason `no_handler`, and a withdrawal is
refused. A lapse needs no handler: an answer after the lapse time is refused as `CLOSED`, and the
next lapse sweep closes the row with nothing to undo, because only the proposal's own records hold
it.

A task's stop withdraws the task's memory proposals through memory's own path, and every other open
proposal of the task through its handler, and the stop fails when one of those has no handler. The
MCP change, the one proposal kind a feature adds, belongs to no task, so no stop meets it. Give any
feature proposal kind that belongs to a task a handler that the stop reaches whatever the switch
says, or a withdrawal path of its own that the stop runs, as memory has.

[Approvals](../policy/approvals.md) owns proposals and how the user answers them.
