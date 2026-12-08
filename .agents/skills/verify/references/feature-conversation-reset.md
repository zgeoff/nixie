# conversation-reset

A reset forgets every message on the conversation thread. The user runs it from the host with
`nixie reset --only conversations --yes`. nixie writes `erasure.started`, deletes the keys of the
thread's records, then writes `erasure.finished` and `log_reset` in one transaction, and restarts.
The next turn starts with no history.

## Sub-features

- host-command: the command prints "nixie removed <n> keys of the conversation up to sequence <n> at
  <time>.", that the server restarts, and a "Key backups" line.
- log: the log holds `erasure.started`, `erasure.finished` with the count of removed keys, and
  `log_reset`, in that order. Each record keeps its `key_id`, and its key is gone from the key
  store.
- page: after the restart, the list "Conversation" holds only the note "reset", "Reset at <time>",
  and no earlier message.
- keeps: the memory items, the other records and the device sessions stay, and the conversation gets
  a new sandbox and a new model session.

## How a user reaches it

- Run `nixie reset --only conversations --yes` on the host. The conversation page shows the reset
  note on its next load.

## How to drive it

Send a message as the `chat` map says, so the thread holds something to forget. Then reset from the
host:

```wringer
bun verify action reset-conversations-from-host
bun verify db query "select kind, payload from records where kind in ('erasure.started', 'erasure.finished', 'log_reset') order by sequence"
```

Wait for the restart, then reload the page and read the note:

```wringer
bun verify browser goto /
bun verify browser snapshot --until-text 'note "reset"' --until-no-text 'Loading the conversation'
```

## Gotchas

- The reset restarts the server and empties the conversation, so drive it after the other checks of
  the run.
- The page can load before the restart finishes and still show the old messages. Reload it after a
  few seconds.
- `erasure.finished` also comes from forgets of other things, such as an image. Filter on
  `json_extract(payload, '$.kind') = 'conversation'`.
