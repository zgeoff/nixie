# Calendar polls

Poll each eligible Google account's primary calendar to start task runs or wake tasks that are
waiting for a calendar event. Keep unmatched changes so tasks can look them up when they open a
wait. Match changes in the trigger core before calling a model. Build this through
[the calendar polling work item](https://linear.app/zgeoff/issue/GEO-2945).

## Shape

```mermaid
flowchart LR
  calendar[Google Calendar] --> reader[Calendar poll adapter]
  reader -->|"Changes and next cursor"| source[Calendar poll source]
  source -->|"One batch per connection"| core[Trigger core]
  core --> change[(Calendar change records)]
  core -->|"Matching batch"| definition[Task definition]
  core -->|"Matching change"| wait[Event wait]
  tool[events.wait] -->|"Look back"| change
  tool --> wait
```

## Contracts

### Calendar poll adapter

In the server, wire the poll source to the adapter and
[eligible Google connections](../../architecture/connectors/connections.md#status-and-scopes). Set
the polling interval and retry logic in the source. Call Google, handle the token format and
translate Google's changes in the adapter. Give the adapter the connection's read fetcher and the
source's stop signal. Keep credentials behind the
[connection boundary](../../architecture/connectors/credentials.md).

```ts
// Calendar poll source calls the Google adapter once per connection.
type CalendarPoll = (input: {
  previous: { syncToken: string; polledAt: number } | null; // polledAt is the last successful poll's start, in epoch ms
  fetch: (url: string, init?: RequestInit) => Promise<Response>; // the connection's read fetcher
  signal: AbortSignal;
}) => Promise<PollResult>;

type PollResult =
  | { kind: 'baseline'; syncToken: string }
  | { kind: 'changes'; syncToken: string; events: CalendarChange[] }
  | { kind: 'resynced'; syncToken: string; events: CalendarChange[]; reason: 'sync_token_gone' }
  | { kind: 'failed'; reason: string; status?: number; retryAfterMs?: number };

// Calendar adapter output, with free text and addresses separated for erasure.
type CalendarChange = {
  eventID: string;
  recurringEventID: string | null;
  status: 'confirmed' | 'tentative' | 'cancelled';
  etag: string | null;
  start: string | null; // instant or all-day date
  end: string | null;
  updated: string | null; // provider timestamp, when supplied
  erasable: {
    title: string | null;
    organizer: string | null;
    attendees: {
      address: string;
      response: 'needsAction' | 'declined' | 'tentative' | 'accepted';
      self: boolean;
    }[];
  };
};
```

### Trigger delivery

Extend the [trigger port](../../architecture/core/triggers.md) with a `poll` source kind and a
calendar change event. Keep schedule, mail, text and direct task input events from the coding stream
in the union. Route calendar changes through their own delivery branch. Use `calendar` as the stable
source ID. In the cursor, map each internal connection ID to its sync token and the start of its
last successful poll.

```ts
// New trigger event variant. The trigger core gets the source ID from the delivery port.
type CalendarPollEvent = {
  kind: 'poll';
  connectionID: string;
  occurredAt: string; // ISO instant at the start of the poll
  dedupeKey: string;
  isKeyPartial?: true; // a cancellation without an etag
  change: CalendarChange;
};

// Calendar batch submitted to the trigger core, including when events is empty.
type CalendarPollBatch = {
  cursor: Record<string, { syncToken: string; polledAt: number }>; // replacement map, pruned at commit
  events: readonly CalendarPollEvent[];
  poll?: { connectionID: string; startedAt: string }; // omitted for cursor cleanup without a poll
  resync?: {
    reason: 'sync_token_gone';
    gapFrom: string; // start of the last successful poll
    recovered: number; // changes selected before deduplication
  };
};
```

Include the poll metadata for an empty baseline or resync. Return the committed cursor map to the
calendar source so a concurrent Forget cannot leave the source using a rejected token. Store the
change in `trigger.polled` with its source, connection, poll time and completed dedupe key. Record a
successful resync in `trigger.resynced` with the connection and gap bounds. Use the poll start for
the end of the gap. When a poll records `trigger.fired`, put the matching change sequences in
`polled` in batch order. Use the poll start for the fire or skip time slot. For a skip, include the
number of matching changes.

### Task definitions and event waits

```yaml
trigger:
  poll:
    calendar:
      cancelled: true
```

```ts
// New trigger variant for a task definition.
type PollTrigger = {
  poll: {
    calendar: {
      connection?: string; // connection short ID, omitted to match across eligible accounts
      cancelled?: boolean; // omitted to match any status, false to match changes that are not cancellations
    };
  };
};

// Input and result of events.wait, for a task step.
type EventWaitInput = {
  on: { calendar: { event: string; connection?: string } };
  since?: string; // ISO instant, defaults to the calling step's start
};
type EventWaitResult = { wait: string; matched: boolean }; // wait is a short ID
```

Arm a definition with `poll.calendar` on the calendar source for its task. If the configured
connection is unavailable, keep the definition armed and match changes when the connection becomes
eligible. When a task opens a wait, store the wait's internal and short IDs, the resolved connection
and event, and the lookback boundary in `task.event_wait_opened`. When a change closes a wait, write
`task.event_wait_met` with the wait ID and a reference to the change. When the task or task run ends
with the wait open, write `task.event_wait_released` with the wait ID and reason.

For `events.wait`, accept a
[Calendar event reference](../../architecture/connectors/google.md#account-selection-and-scopes) or
a bare provider event ID. Resolve the account against eligible connections and the task's pins for
`events.wait`. Bind the wait to an eligible account specified by the event reference or
`connection`. Reject conflicting choices. If the caller leaves the account out, use the sole
eligible account the task can reach. Ask the caller to choose when the task can reach more than one
eligible account. Accept waits only on the primary calendar. Declare the `note` effect for the local
write.

| When the caller                                                   | Return                 |
| ----------------------------------------------------------------- | ---------------------- |
| Calls from the conversation                                       | `NOT_A_TASK`           |
| Has no eligible account or names an account the task cannot reach | `CONNECTION_NOT_FOUND` |
| Looks back more than 7 days                                       | `SINCE_TOO_OLD`        |
| Tries to open a 21st event wait                                   | `TOO_MANY_WAITS`       |

## Constraints

### Polling and resync

- With the `google` feature on, poll eligible connections one at a time. Use a 5-minute interval for
  a healthy connection and require the `calendar.events` scope and a status of `active`, `failing`
  or `expiring`.
- Use the connection's read fetcher for background calls. With `google` off, leave the poll source
  and `events.wait` out of startup. See
  [feature switches](../../decisions/0057-every-optional-feature-has-a-switch.md).
- For baseline, incremental and resync polls, use `events.list` on `primary` with
  `showDeleted: true` and recurrence expansion off. Finish paging before using the final
  `nextSyncToken`.
  [Google Calendar sync](https://developers.google.com/workspace/calendar/api/guides/sync).
- On a first poll, deliver the baseline token with an empty batch so existing calendar entries do
  not wake tasks. On an incremental poll, pass the last committed `syncToken`.
- On HTTP 410, list the calendar again without a token. Keep events whose `updated` is at or after
  10 minutes before the last successful poll began. Leave out undated cancellations because Google
  can return old cancellations in the full list. Deliver the selected events with the new token and
  the resync metadata.
  [Google Calendar event fields](https://developers.google.com/workspace/calendar/api/v3/reference/events).
- If a fetch or delivery fails before commit, keep the last committed cursor. Retry after 1 minute,
  doubling after each failure up to 1 hour. Honor a longer provider retry delay.
- Start at `running`. Report `unhealthy` when a connection reaches 3 consecutive failures. Recover
  to `running` when each remaining eligible connection has no outstanding failures. Discard failure
  counts for connections that leave the eligible set.
- At commit, discard results and cursor entries once Forget starts for the connection. If no other
  connection is due, submit an empty delivery to prune the cursor. Keep the cursor on a temporary
  loss of eligibility.

### Delivering a calendar batch

- Commit one connection's changes, met waits, definition outcomes, resync record and cursor in the
  same [delivery transaction](../../architecture/core/triggers.md#delivery-and-restart). Advance the
  cursor when the batch is empty or deduplication discards its changes.
- Key changes by connection ID, event ID and `etag`. When Google omits the tag on a cancellation,
  use the connection ID, event ID, a cancellation marker, and the sequence of that event's latest
  recorded change with a tag, or zero if none exists. A cancellation after a recorded restoration
  then gets a distinct key.
- Record new changes in batch order, meeting each change's open waits from oldest to newest.
- After deduplication, match newly recorded changes against the calendar definitions armed in the
  transaction. Use the definition's filter as the scope for its calendar input. Require each
  configured field to match. Record at most one fire or skip per definition per batch, keyed by
  definition ID and the first matching change's key.
- If the task is held, record `task_held`. Otherwise, when a task run is pending or active, record
  `still_running`. For an eligible failed task, use the
  [definition's revival path](../../architecture/core/triggers.md#scheduled-targets).
- During a system pause or spending stop, accept calendar changes and queue eligible wakes. Use the
  task's own hold and run state to choose a fire or skip. The task runner applies system holds when
  claiming work. Keep the schedule watermark as it is when a calendar trigger fires. A calendar fire
  has no next scheduled time, catch-up or missed slots.

### Opening and closing waits

- Match on the connection and either the provider event ID or a recurring series ID in the change.
  If the same task has an open wait for the resolved connection and event, return the existing
  wait's short ID and keep its lookback boundary.
- When opening a wait, write it during the tool call and search for the oldest matching change at or
  after `since` in the same
  [write transaction](../../architecture/core/event-log.md#write-transactions). Check the calling
  step's lease in that transaction. Return `matched: true` when the transaction closes the wait and
  queues its wake.
- When a delivery meets an open wait, close it and queue its wake in the delivery transaction.
  Require the change's poll time to be at or after `since`. Close the wait once, using whichever
  matching change lookback or delivery finds first.
- Count the wait with the task's [inbox waits](../../architecture/core/tasks.md#inbox-and-waits).
  Apply the 20-wait limit to open calendar waits. If you forget the connection, nixie releases the
  wait when the task or task run ends.
- Render a met wait or calendar fire from its referenced changes. Give the task the change fields as
  outside content and use connection-qualified event references for follow-up calls. Treat either
  wake as an external event at hop zero. When a change's key has been erased, render the change as
  forgotten.
- When the Google feature is off, read committed wakes from the log without a provider call.

### Erasing a change

- Keep the title, organizer address and attendee data under the change record's erasure key. Keep
  the identity, timing and dedupe data needed for replay outside those fields.
- When you forget a met wait or calendar fire through `conversation.forget`, erase the content of
  its referenced changes and clean up sessions on threads that received those changes. Keep the
  dedupe and match data. Follow
  [record erasure](../../architecture/core/forgetting.md#what-a-forget-reaches).
- When you forget the connection, keep the change records under the same record erasure rules. Keep
  unmatched changes for lookback. Apply record erasure to those changes once a task record refers to
  them. Match erased changes by ID and render them as forgotten.

## Accepted risks

When a token expires, the resync can miss an undated cancellation or a change that leaves `updated`
unchanged. The resync recovers an event's latest state, so a task may miss intermediate changes. Use
the resync record's gap bounds to check the interval with Google.

## Builder decides

- Choose the projections for change lookup and open waits. Choose the refusal codes and wording for
  invalid account choices and unsupported calendars.
- Choose how to verify rollback with a seeded calendar definition and persisted calendar records.
  Keep the definitions format number. Check that the target release starts, skips the unsupported
  definition and continues to seed supported definitions.

## Out of scope

- Google push delivery and calendars other than the primary calendar.
- Creating a calendar trigger from chat. See
  [task changes from the conversation](../../architecture/core/definitions.md#task-changes-from-the-conversation).
- Pruning stored changes or adding a source health view.

## Open questions

The owner settles the public names and whether to show resync notices in
[the calendar polling work item](https://linear.app/zgeoff/issue/GEO-2945). Until then, use the
names in this design and record resyncs without a conversation notice.
