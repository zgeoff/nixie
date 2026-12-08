# Calendar polls

- **Status:** draft
- **Work items:** [the calendar polls](https://linear.app/zgeoff/issue/GEO-2945). They build on
  [the schedule source and the trigger core](https://linear.app/zgeoff/issue/GEO-1835).
- **Mail:** the [mailbox](../../architecture/core/mailbox.md) and the
  [Gmail tools](../../architecture/connectors/gmail-tools.md) cover mail, so this design covers the
  calendar alone.

Every 5 minutes, nixie asks Google Calendar what changed for each Google connection that may be
polled. Each newly delivered change becomes one record. That record meets each open wait on its
event. Each [task definition](../../architecture/core/definitions.md#task-definitions) whose `poll`
trigger matches one or more changes of a batch fires once for that batch, unless the fire skips. The
records, the met waits, the fires and the service's cursor commit in one write transaction of the
[trigger core](../../architecture/core/triggers.md). A batch that fails to commit leaves the cursor
where it was, so the next poll asks for the same changes again, and the dedupe keys repeat none.
When Calendar refuses the cursor, the poll resyncs, and the [resync](#the-first-poll-and-a-resync)
can miss a change. A task waits on one calendar event through a tool, and the wait also sees a
change that arrived before it opened.

A builder builds the poll source, the changes to the triggers and tasks modules, and `events.wait`
from this design. The owner settles the [open questions](#open-questions).

This design uses the terms below. The linked docs define each one in full.

| Term             | Meaning                                                                                                                                                              |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| poll             | one pass over every page of Calendar's changes for one connection                                                                                                    |
| polled event     | one change to one calendar event                                                                                                                                     |
| event wait       | a task's wait on one calendar event, opened by `events.wait`                                                                                                         |
| open wait        | an event wait, or a [message wait](../../architecture/core/task-messages.md), that nothing has answered or released yet                                              |
| armed            | a definition that has a trigger, is enabled, and is in the last accepted seed ([trigger core terms](../../architecture/core/triggers.md#which-definitions-can-fire)) |
| fire             | one event of a definition's trigger, recorded as `trigger.fired` or `trigger.skipped` ([fire records](../../architecture/core/triggers.md#one-deliver-call))         |
| fire answer      | the tasks module's answer to a fire: take it, or skip it ([the fire answer](../../architecture/core/definitions.md#what-opens-a-task-run))                           |
| dedupe key       | the text that identifies one polled event or one fire; a record claims it, and `trigger_keys` holds each claimed key                                                 |
| erasure key      | the encryption key of one record alone, which encrypts that record's free text ([forgetting](../../architecture/core/forgetting.md))                                 |
| seed             | the load of the definitions repo into nixie ([the seed](../../architecture/core/definitions.md#seeding))                                                             |
| inbox record     | a record that lands in a task's inbox and wakes it ([the inbox](../../architecture/core/tasks.md#the-inbox))                                                         |
| the core         | `deliverTriggerBatch`, which each source reaches through `deliver` ([the port](../../architecture/core/triggers.md#what-a-source-hands-over))                        |
| met record       | `task.event_wait_met`: the inbox record that tells a task its event wait matched                                                                                     |
| the conversation | the task that holds your chat with nixie ([tasks](../../architecture/core/tasks.md))                                                                                 |
| effect           | what a tool may do, which policy rules match on ([effects](../../architecture/policy/decision-point.md#effects-and-declarations))                                    |

## Shape

```mermaid
flowchart LR
  google[Google Calendar] -->|"events.list"| source[calendar poll source]
  source -->|"deliver: events and cursor"| core[deliverTriggerBatch]
  core -->|"trigger.polled"| polled[(trigger_polled)]
  core -->|"task.event_wait_met"| waiting[task with an event wait]
  core -->|"trigger.fired or trigger.skipped"| defn[definition's task]
  tool[events.wait] -->|"look back since"| polled
  tool -->|"task.event_wait_opened"| waiting
```

## Contracts

### The poll spec

```ts
// connectors module. Fills `polls` of Connector in the connector design:
// ../platform/connectors/connector.md#the-interface. The Google connector declares calendarPoll.
interface PollSpec<Cursor extends JSONValue> {
  source: string; // the trigger source's ID, `calendar` for the Google connector; one source covers every connection
  scopes: string[]; // ['calendar.events']
  begin(context: ConnectorContext): Promise<Cursor>; // the service's cursor at this moment; finds no event
  poll(
    cursor: Cursor,
    lastGoodPoll: number,
    context: ConnectorContext,
  ): Promise<PollAnswer<Cursor>>;
  // lastGoodPoll: the start of the connection's last good poll, epoch ms. Only a resync reads it.
}

type PollAnswer<Cursor> =
  | { kind: 'changes'; cursor: Cursor; events: PolledPayload[] }
  | { kind: 'resynced'; cursor: Cursor; events: PolledPayload[]; reason: ResyncReason }
  | { kind: 'failed'; reason: string; status?: number; after?: number }; // after: the service's retry time, ms

type ResyncReason = 'sync_token_gone'; // Calendar's 410

type CalendarCursor = { syncToken: string };
```

```ts
// connectors module. The server app builds one and passes it to startTriggerSources beside the
// schedule source.
declare function buildPollSource<Cursor extends JSONValue>(input: {
  spec: PollSpec<Cursor>;
  clock: Clock;
  listConnections: () => Promise<PollConnection[]>; // each Google connection whose status is not `forgotten`
  readContext: (connectionID: string) => ConnectorContext; // the fetcher of that connection
}): TriggerSource;

interface PollConnection {
  connectionID: string; // the connection's UUID; a tool shows the model its short ID instead
  status: ConnectionStatus; // libs/contract
  grantedScopes: string[];
}

// The source's cursor in trigger_sources: one entry per connection it polls.
type PollSourceCursor<Cursor> = Record<string, { cursor: Cursor; polledAt: number }>; // key: connectionID
// polledAt: the start of the connection's last good poll, epoch ms
```

### The polled events

```ts
// triggers module. The member of TriggerEvent that a poll source builds.
interface PollEvent {
  kind: 'poll';
  connectionID: string;
  dedupeKey: string;
  // The connector builds it. The Google connector builds '<connectionID>|<eventID>|<etag>', or,
  // for a cancellation that Google sends without an etag, '<connectionID>|<eventID>|cancelled'.
  isKeyPartial?: true;
  // The connector sets it when the service gave the event no version to end the key with, as the
  // Google connector does for that cancellation. To a partial key, the core appends '|<sequence>':
  // the sequence of the event's newest trigger_polled row with a whole key, or 0 when it has none.
  occurredAt: string; // ISO: the start of the poll that found it
  payload: PolledPayload;
}

// The triggers module holds a polled event as JSON and names no connector, so its contracts take
// PolledPayload. The Google module owns the shape below, and its connector builds it into a
// PolledPayload.
type PolledPayload = JSONObject;

// google module. A field marked erasable sits in the erasable fields of the trigger.polled record.
interface PolledCalendarChange {
  service: 'calendar';
  calendarID: 'primary';
  eventID: string;
  recurringEventID: string | null; // set for one instance of a recurring event
  status: 'confirmed' | 'tentative' | 'cancelled';
  // Google can send a cancelled event with its ID alone, so each field below is null or empty when
  // Google leaves it out.
  etag: string | null;
  start: string | null; // ISO instant, or 'YYYY-MM-DD' for an all-day event
  end: string | null;
  updated: string | null; // ISO
  title: string | null; // erasable
  organizer: string | null; // erasable: an address
  attendees: {
    address: string;
    response: 'needsAction' | 'declined' | 'tentative' | 'accepted';
    self: boolean;
  }[]; // erasable
}
```

### The `poll` trigger

```yaml
# tasks/cancelled-meeting/task.yaml
name: Free the cancelled slot
brief: Read the cancelled event and offer the slot to the next meeting on the list.
trigger:
  poll:
    calendar:
      cancelled: true
```

```ts
// contract lib, beside Trigger. Every key inside `calendar` is optional. Each key that the filter
// sets must match.
type Trigger = { schedule: Schedule } | { at: string } | { poll: PollFilter }; // …existing members

type PollFilter = {
  calendar: {
    connection?: string; // a connection's short ID; omitted: every Google connection
    cancelled?: boolean; // true: only cancellations; omitted: every change
  };
};
```

### The event wait

```ts
const wait = await call('events.wait', { on: { calendar: { event: '5k2q8m1v9r' } } });
// → { wait: 'w7q2m4', matched: false }
//   or { wait: 'w7q2m4', matched: true }: a polled event at or after the input's `since` matched,
//   and the wait's met record is in the task's inbox now

// Errors:
//   NOT_A_TASK            the conversation called it
//   CONNECTION_NOT_FOUND  no connection the caller reaches holds that short ID
//   SINCE_TOO_OLD         `since` is more than 7 days back
//   TOO_MANY_WAITS        the task already holds 20 open event waits

// triggers module. The tool's effect is `note`, the effect of task.message: it changes only
// nixie's own records. Its input:
interface EventWaitInput {
  on: EventWaitOn;
  since?: string; // ISO; default: the start of the step that calls the tool; at most 7 days back
}

// contract lib, beside PollFilter
type EventWaitOn = { calendar: { connection?: string; event: string } }; // matches the event and each of its instances
```

The caller must set the `connection` key when it reaches 2 or more Google connections. When the
caller reaches one, the key binds to that connection, as
[the connection argument](../platform/connectors/connector.md#the-connection-argument) sets out.

```ts
// tasks module. On the task's thread. The tool writes it through the tasks module.
interface TaskEventWaitOpened {
  waitID: string; // random UUID
  shortID: string; // createShortID: the `wait` the model sees
  source: string; // a source ID that a connector's PollSpec declares
  connectionID: string;
  match: string; // the event ID
  since: string;
}

// An inbox record: it wakes the task with the cause `event`, and closes the wait.
interface TaskEventWaitMet {
  waitID: string;
  polled: number; // the sequence of the trigger.polled record
}

// Not an inbox record. It closes the wait unmet.
interface TaskEventWaitReleased {
  waitID: string;
  cause: 'done' | 'failed' | 'stopped' | 'closed' | 'task_run_ended';
}
```

```ts
// tasks module. The core and the tool call these inside their own transaction.
declare function readOpenEventWaitsInTransaction(
  tx: Transaction,
  source: string,
  connectionID: string,
): Promise<OpenEventWait[]>; // oldest first
declare function writeEventWaitMetInTransaction(
  tx: Transaction,
  waitID: string,
  polled: number,
): Promise<void>;
```

### The records and the tables

```ts
// triggers module. On no thread. The one copy of a polled event's content.
interface TriggerPolled {
  source: string; // a source ID that a connector's PollSpec declares
  connectionID: string;
  dedupeKey: string;
  isKeyPartial?: true; // as on the PollEvent; the fold sets has_whole_key to 0 with it, and to 1 without
  polledAt: string;
  event: PolledPayload;
}

// triggers module. On no thread. No erasable field.
interface TriggerResynced {
  source: string; // a source ID that a connector's PollSpec declares
  connectionID: string;
  reason: ResyncReason;
  gapFrom: string; // the start of the last good poll
  gapTo: string; // the start of this poll
  recovered: number; // the events of the gap this poll delivered, before dedupe
}
```

For a poll, `trigger.fired`, one of
[the 2 fire records](../../architecture/core/triggers.md#one-deliver-call), holds `kind: 'poll'` and
`polled`, the sequences of its `trigger.polled` records, oldest first. `trigger.skipped` holds no
field of its own for a poll.

```text
2 projections, one appended migration:
trigger_polled     triggers module. key sequence. source_id, connection_id, match (the event ID),
                   recurring_id, has_whole_key, polled_at (epoch ms: the start of the poll that found it).
                   From trigger.polled. Never deleted.
task_event_waits   tasks module. key wait_id. short_id, task_id, source_id, connection_id, match,
                   state (open | met | released), updated_sequence.
                   From the 3 task.event_wait_* records.
```

## Constraints

### The polls

- Every 5 minutes, the source polls each connection that `listConnections` returns, one connection
  at a time. It polls a connection only when its status is `active`, `failing` or `expiring` and it
  holds every scope of the spec.
- The poll calls `events.list` on `primary` with `showDeleted: true` and 2500 events a page, over
  every page, and stores the `nextSyncToken` of the last page. An incremental poll passes the stored
  `syncToken`. The first list and the full list after a 410 pass no token.
- One poll of one connection is one `deliver` call. The call holds every event the poll found, and
  the whole source cursor with that connection's new entry. A sync token covers every change before
  it, so the cursor commits only with all of them.
- At its next `deliver`, the source drops the cursor entry of each connection that `listConnections`
  no longer returns.
- A poll fails when the fetcher or the service fails, or when `deliver` throws. The source keeps
  that connection's last committed cursor. It polls the connection again 1 minute after the first
  failure, and doubles the wait after each further failure, up to 1 hour. When the service gives a
  longer retry time, the source waits that long instead.
- After 3 failed polls in a row of any connection, the source reports `unhealthy` through
  `reportHealth`, and `startTriggerSources` logs the change. When the last poll of every connection
  is good, it reports `running`.
- The polls make read calls only, through the connection's fetcher. A poll is not a tool call, so it
  never reaches the [decision point](../../architecture/policy/decision-point.md), and a model reads
  its result only inside a task.

### The first poll and a resync

- The first poll of a connection calls `begin`, which takes the sync token from Calendar's full
  list, and delivers no event. Changes from before the connection therefore never wake a task.
- When Calendar answers 410, the poll resyncs. It lists the calendar in full with no token, for the
  new token, and keeps each event whose `updated` is no earlier than 10 minutes before
  `lastGoodPoll`. It drops each cancelled event with no `updated`, because a full list also returns
  old cancellations, and nothing dates them.
- A resync delivers its events in one batch with its new cursor, and the core writes one
  `trigger.resynced`. The core uses the dedupe keys to drop each event of the gap that nixie already
  delivered.
- A resync can miss a change that left `updated` alone, such as a reminder edit, and a cancellation
  that Google sent with its ID alone. An event that changed twice in the gap arrives as one event,
  in its latest state.

### One `deliver` call of a poll batch

The core runs these steps inside the transaction of
[one `deliver` call](../../architecture/core/triggers.md#one-deliver-call). Steps 1 to 3 run for
each poll event, in batch order. Step 4 runs once, after the last event.

1. For an event whose dedupe key is partial, the core first completes the key with the sequence of
   the event's newest `trigger_polled` row that has a whole key. A replay finds the same row, and a
   restore of the event adds a newer one. When `trigger_keys` holds the event's dedupe key, or an
   earlier event of the batch claimed it, the core skips the event.
2. The core writes `trigger.polled`. Its fold claims the dedupe key and adds the `trigger_polled`
   row.
3. For each open event wait of the source and the connection whose `match` equals the event ID or
   the recurring event ID, oldest first, the core calls `writeEventWaitMetInTransaction`.
4. For each armed definition of the source that one or more new events of the batch match, by
   definition ID, the core decides once, by the rows after the dedupe check in
   [the core's table](../../architecture/core/triggers.md#one-deliver-call): it writes nothing for a
   definition that is withdrawn, `trigger.skipped` when the fire answer is `still_running` or
   `held`, and `trigger.fired` otherwise. The fire takes `definitionHash` from the armed row. Its
   dedupe key is `<definitionID>|<the dedupe key of its first matching event>`, and its `polled`
   holds the sequence of each matching event.

- The core stores the cursor of a poll batch whether or not its events were new.
- While nixie is [paused](../../architecture/core/pause.md), the core delivers poll events as on any
  other day. Their fires and met waits stay in the inbox, and no task takes a step until the resume.
- Every event of a batch shares one `occurredAt`, the start of its poll. A poll fire sets
  `scheduledFor` to it, `skipped` (the missed slots) to `[]` and `skippedCount` to 0. A poll skip
  sets `scheduledFor` to `[occurredAt]`, and `count` to the number of its matching events.
- A poll event never moves a definition's
  [watermark](../../architecture/core/triggers.md#which-definitions-can-fire).
- A change that matches a definition while its task run is open or pending skips with
  `still_running`, so that change never opens a task run.
- A `cancelled: true` filter matches only `status: cancelled`.

### Event waits

- `events.wait` writes `task.event_wait_opened` in a write transaction of its own, while its step
  runs. In the same transaction, it reads the `trigger_polled` rows of the source and the connection
  whose `polled_at` is at or after `since`. When one matches, the tool writes `task.event_wait_met`
  for the oldest.
- nixie has [one writer](../../architecture/core/database.md#the-single-writer), so each
  `events.wait` transaction commits either before or after each `deliver` transaction. An event that
  commits first is in `trigger_polled` when the wait looks back. A wait that commits first is open
  when `deliver` runs.
- A wait is met at most once. Its met record and its change of state commit in one transaction.
- When the task already holds an open wait with the same `on`, the tool returns that wait and writes
  nothing.
- The tasks module writes `task.event_wait_released` for each open wait of a task, in the commit
  that ends the task as done, fails it, stops it or closes it. For a definition's task, it also
  writes one in the transaction that ends the task run that opened the wait.
- The tasks module counts an open event wait wherever it counts a message wait. A task run with an
  open event wait is therefore waiting on a reply: a fire of its definition skips with
  `still_running`, and the step that the met record wakes runs inside that task run.
- A met wait and a poll fire wake their task with the cause `event`, so the next step runs at hop 0
  of [task messages](../../architecture/core/task-messages.md). A met record that the look back
  writes does the same: the change came from outside, whichever path found it.
- The conversation never opens an event wait. It starts a task that waits instead.
- A wait on a forgotten connection stays open until the tasks module releases it, because no poll of
  that connection runs.
- The step renders a met wait or a poll fire from the `trigger.polled` records at the sequences in
  `polled`, as outside content, with the source and the connection. The render shows Google's IDs
  and no ID of the record, so the wait's short ID is the one nixie ID of this design that the model
  sees. When a record's erasure key is gone, the step renders the event as forgotten.

### Free text and erasure

- A polled event's free text sits in the erasable fields of its `trigger.polled` record, under that
  record's erasure key.
- A Forget of the connection keeps every `trigger.polled` record and its erasure key, as the Forget
  of [google connections](../../architecture/connectors/google-connections.md) keeps every other
  record that names the account.
- A `trigger.polled` record is on no thread, so you erase it through the record on a task's thread
  that names it: a `task.event_wait_met` or a poll `trigger.fired`. `conversation.forget` on that
  record, by its thread and sequence as
  [forgetting a record](../../architecture/channels/api.md#forgetting-a-record) sets, also deletes
  the erasure key of each `trigger.polled` record it names. The forget runs the session cleanup of
  every task whose met wait or poll fire names one of those records.
- `task.event_wait_met` and `trigger.fired` join `forgettableKinds`, and `trigger.polled` joins its
  exceptions.
- A polled event that met no wait and fired nothing sits on no task's thread, and has no forget. No
  model read its text.
- The release a rollback returns to answers `RECORD_NOT_FOUND` for a forget of either kind.
- A payload holds the title, the organizer and the attendees only in its erasable fields. Its plain
  fields hold Google's IDs, the `etag`, times and statuses. The projections hold IDs, flags, a
  wait's state and times. A cursor holds the sync token, which Google keeps opaque, and the time of
  the connection's last good poll.
- `trigger_polled` grows by one row per polled event. `trigger_keys` grows by one row per polled
  event, and one per poll fire or skip.

### Boundaries

- The connectors module holds `buildPollSource` and the poll spec, and imports the triggers module's
  port types. The triggers module imports no connectors code. The server app passes the triggers
  module the connection lookup that `events.wait` needs.
- The triggers module holds `events.wait`, the filter match and `trigger_polled`. The tasks module
  holds the event waits and their table.
- The design adds no config key. The 5 minutes, the 7 days and the 20 waits are constants.
- The `google` section of the deployment config switches the calendar polls, as
  [decision 0057](../../decisions/0057-every-optional-feature-has-a-switch.md) sets. With no
  `google` section, no connector declares a poll, so the server app builds no poll source and
  registers no `events.wait` tool.

### A rollback

The seed of the release a rollback returns to skips each definition whose trigger holds `poll`, so
it never runs, and logs a warning that names the definition and the field. It drops `events.wait`
from a definition's `tools` with a warning, and keeps the rest of that definition.

Keep the definitions format number unchanged, so the release a rollback returns to still reads the
manifest ([the folder and the keys](../../architecture/core/definitions.md#the-definitions-format)).

## Changes to the trigger core and the baseline

This design extends [the trigger core](../../architecture/core/triggers.md) in these places:

- `TriggerSource.kind` takes `'poll'`, and `TriggerEvent` becomes the union of its schedule member
  and `PollEvent`.
- `ArmedDefinition.source` takes the ID of a source that a connector declares, and the core names no
  source. The seed arms a `poll.calendar` trigger on the connector's calendar source, `calendar` for
  Google; the composition root passes the triggers module the list of source IDs that the connectors
  in force declare.
- `readNextFire` returns null for a `poll` trigger. `renderTrigger` renders one, such as 'on a
  cancelled calendar event', with `next: null`.
- A poll batch goes through [the steps above](#one-deliver-call-of-a-poll-batch), and the pause
  holds back only schedule events.

It replaces these parts of
[the trigger source design](../platform/channels/trigger-source.md#polls):

- In place of a record of the possible gap, a resync delivers the gap's events from the time of the
  last good poll.
- In place of job filters in `deliver`, the core matches the `poll` filters of definitions and the
  event waits.

A pause holds schedule fires, as
[what a pause stops](../../architecture/core/pause.md#what-a-pause-stops) covers. A poll fire lands
while paused, and its task run opens after the resume.

## Decisions

- **One source per service, with a cursor per connection.** `startTriggerSources` takes a fixed list
  at start, and connections come and go at runtime.
- **A wait names one event.** A match by ID keeps free text out of the projections, and covers an
  answer to an invitation. Wider filters belong to definitions.
- **A polled event is forgotten through the task record that names it.** The built forget names a
  record by its thread and sequence, and a met wait or a poll fire is where you see the event.
- **nixie stores every polled event, matched or not.** The look back needs it, so a change that
  lands before the wait opens still wakes the task.
- **A resync recovers the gap from the time of the last good poll.** A task that waits on a change
  would otherwise wait for good after a week of downtime.
- **Poll events deliver while nixie is paused.** The inbox takes records while paused, and no task
  takes a step until the resume. A catch-up rebuilds a missed slot of a schedule, but it cannot
  rebuild a missed change.
- **Only the `primary` calendar.** Another calendar is one more spec entry later.
- **The dedupe key holds the event's `etag`.** Google keeps `updated` for a reminder edit. The
  design takes the `etag` to change with each change of the event, as an HTTP entity tag does;
  Google's reference calls it only the resource's ETag. The Google connector marks the key of a
  cancellation without an `etag` as partial, and the core ends a partial key with the sequence of
  the event's newest change that has a whole key. A replay then repeats the key, and a cancellation
  after a restore gets a new key.
- **One batch gives a definition at most one fire, for all its matching events.** A second fire in
  the batch would skip as `still_running`, and its change would open no task run.

## Builder decides

- The names of internal functions, the module of the constants, and the test layout.
- The wording of the rendered event, within the outside-content rule.
- The error wording of `events.wait`.

## Out of scope

- Push from Google, webhooks and held streams
  ([the trigger source](../platform/channels/trigger-source.md#webhooks-and-streams)).
- Calendars other than `primary`.
- A `poll` trigger from chat: `task.define` takes `schedule` and `at`
  ([definitions from chat](../../architecture/core/definitions.md#changes-from-the-conversation)).
- A view of source health and of `trigger.resynced` records.
- Pruning `trigger_polled`.
- The Calendar tools, which are built:
  [Calendar and Drive tools](../../architecture/connectors/calendar-drive-tools.md).

## Open questions

These sit in [the calendar polls issue](https://linear.app/zgeoff/issue/GEO-2945) for the owner:

- **The names: `events.wait`, the record kinds, and the `poll` and `calendar` keys.** Until the
  owner settles them, the names here hold.
- **Does nixie tell you in the conversation when a poll resyncs?** Until the owner settles it, nixie
  tells you nothing there: the records and the log hold it.
