# health

The user opens `/health` to see whether each part of nixie is well. The parts that aren't come
first, each with its reason.

## Sub-features

- parts: each part, such as the disk or the sandbox host, with its reason or its note.
- last-backup: when storage last took a backup, or that a restore holds the backups back until the
  user resumes nixie. Can't be driven: a backup that storage took, because `local` runs no backup
  job, and a restore, because no command makes one.
- providers: how each model provider that the user connected stands. To connect one, follow the
  [models map](feature-models.md).

## How a user reaches it

- Press "Health" in the main navigation.
- Press "What keeps failing" at the part for background work to open the
  [failures page](feature-failures.md).

## How to drive it

Make nixie read its disk as nearly full, with no real disk filled, then as it is again:

```wringer
bun verify browser goto /health
bun verify action disk --state full
bun verify browser snapshot --wait-ms 90000 --until-text '93% full'
bun verify action disk --state real
bun verify browser snapshot --wait-ms 90000 --until-no-text '93% full'
```

To check the sandbox host the same way, turn it off with
`bun verify action sandbox-host --state off`. The user then sees that the host does not answer. Turn
it on again with `--state on`.

To see a late backup, start the test build with `NIXIE_VERIFY_BACKUPS=1`. nixie then makes a copy
each hour, and nothing takes it. Move the clock past two of those hours:

```wringer
bun verify action advance-clock --minutes 125
bun verify browser snapshot --wait-ms 90000 --until-text 'No backup was received'
```

## Gotchas

- The page reads the parts once a minute, on the browser's own clock, which no command moves. Open
  it again with `browser goto /health` to read them at once.
- Each part shows as not checked yet for a moment after nixie starts.
- Set the disk and the sandbox host back before you check another feature. Both stay as you set them
  when nixie restarts.
