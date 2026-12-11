# The log

- **Status:** draft
- **Part of:** [rules decide the gates](README.md), pull request 4

The log grant goes. Each log read defaults to the caller's own thread, can name another, and opens
any event by its ID.

## Shape

```mermaid
flowchart LR
  conv[conversation] -->|"thread: a task's short ID"| task[a task's thread]
  task -->|"thread: conversation"| conv
  any[any caller] -->|"record: an event ID"| event[one event, from any thread]
```

## Contracts

```ts
// modules/memory
log.read({ query: 'Lisbon' }); // the caller's own thread: the conversation's, or a task's
log.read({ thread: 'o40xsu3oui', query: 'invoice' }); // a task's thread, by its short ID
log.read({ thread: 'conversation' }); // the conversation's thread, from a task
log.read({ record: '96180' }); // one event, from any thread
log.read_image({ eventID: '96180', number: 1 }); // any thread
```

## Constraints

- `log.read` and its search read the caller's own thread unless `thread` names another. A task names
  the conversation as `conversation`, and any caller names a task by its short ID.
- Opening one event by its ID, with `record` or with `log.read_image`, works from any thread, and
  the event keeps its source marking.
- A record forget clears the forgotten content from every open task session, since any task can read
  any thread. A conversation reset cleans every open task session the same way before it stops the
  work.
- The `log` start option, its grant and the grant chain are gone. A definition file that still sets
  `log` loads, and the seed warns that the option does nothing.

## Decisions

- **The log grant goes.** Each log read defaults to the caller's thread and can name another, in
  both directions.

## Designer's calls and assumptions

- **Assumes an event ID is unique across threads.** The `records` table keys every event by one
  `sequence`, which `0001-event-log-migration` declares as its primary key. Before building on it,
  the builder reads two events from different threads by ID. When either read fails, the builder
  stops and says why in the PR.

## Accepted risks

None.

## Builder decides

Nothing beyond the [README's list](README.md#builder-decides).

## Out of scope

Nothing beyond the [README's list](README.md#out-of-scope).

## Open questions

None.
