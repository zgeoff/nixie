# health

The user opens `/health` to read how their plan sign-ins stand, and which part of nixie isn't ready.

## Sub-features

- status: read how nixie is doing even when no checks appear. You can't tell whether nixie is ready
  from the count alone.
- not ready: look under "Not ready" for each failed check and its reason. The heading goes away when
  every check passes.
- ready: read "Notes from ready checks" for reports such as plan sign-ins under "Models". Expand
  "Other ready checks" for any remaining checks. When at least one check passes and none has a note,
  expand "Ready checks".
- addresses: `/health/ready` reports only nixie's overall status as JSON.

## How a user reaches it

- Open "Tinker" and press "Health" under "Costs and health".

## How to drive it

Make nixie read its disk as nearly full, with no real disk filled. Then set it back. For a plan that
needs a new sign-in, wait for "needs a new sign-in" in the last command, in place of "signed in":

```wringer
bun verify action disk --state full
bun verify browser goto /health
bun verify browser snapshot --until-text '93% full'
bun verify action disk --state real
bun verify browser goto /health
bun verify browser snapshot --until-text 'signed in' --until-no-text '93% full'
```

Turn the sandbox host off with `action sandbox-host --state off`, and open the page again. The page
names the host and its reason, even while nixie is paused. Set the host back with `--state on`.

To sign a plan in, and end its sign-in, follow the [models map](feature-models.md).

To see turns that keep failing, make the model's service refuse each request, and send a message:

```wringer
bun verify action model-service --state off
bun verify action post-message --text 'Are the plums ripe?'
```

nixie tries again after 30 seconds, then after twice as long each time. Move the clock past each
wait with `action advance-clock --minutes 2`. From the third failure in a row, look for "Turns" on
the page. To clear it, queue a reply, set the service back with `--state on`, and move the clock
past the next wait.

To see each part as not checked yet, restart nixie on the same store with
`action advance-clock --minutes 1 --off`, and open the page at once.

To see a damaged store, find the `rootpage` of an index that nixie doesn't read as it starts, such
as `notebook_links_to`, in the table `sqlite_schema`. Then damage it with a script of your own, in
the file that `up` prints as `db`. Run `pragma wal_checkpoint(truncate)` first, until its `busy` is
0, because a copy of the page in the write-ahead log would undo the damage. Then write one page of
`0xff` over the index, and restart nixie the same way. Look for "Store" on the page, and for
`unready` from `/health/ready`. Run `up --restart` or `action reset-data` afterwards, because no
other command gives a whole store again.

## Gotchas

- Press "Reload" to read a fresh report. nixie checks each part about twice a minute. The page
  doesn't refresh on a timer.
- When nixie doesn't respond or reports that it's stopping, the web client retries the request for
  at least eight minutes. Look for a banner while nixie is out of reach, stopping or restarting. On
  a first visit, look for the loading message. If a reload fails, read the warning above the
  previous report. Press "Reload" to try again.
- When nixie is still starting or a proxy returns 502, the web client retries once after about a
  second. If that fails, look for a loading error on the page. No banner appears.
- Just after nixie starts, each part briefly appears as not checked yet. The store and the models
  can stay in that state for a second or more. Meanwhile, nixie checks both every second.
- Read `/health/ready` with `http request --endpoint web --path /health/ready`. Without the
  endpoint, the request goes to the harness and gets a 404.
- Set the disk, the sandbox host and the model's service back before you check another feature. Each
  stays as you set it when nixie restarts.
