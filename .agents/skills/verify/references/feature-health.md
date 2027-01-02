# health

The user opens `/health` to read how their plan sign-ins stand, and which part of nixie isn't ready.
Every page also shows each platform issue, which is something nixie can't do until it is fixed.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- status: read how nixie is doing even when no checks appear. You can't tell whether nixie is ready
  from the count alone.
- checks: read the "Health checks" list below the summary. Look first for "Not ready" and the reason
  beside each failed check. Ready checks with notes, such as plan sign-ins under "Models", come
  next, followed by the other ready checks.
- sign-in warnings: a provider that refused a key or ended a sign-in appears as "Not ready". Check
  that nixie omits the user's account name from the warning, because the warning can appear on a
  locked screen.
- platform issues: look for a link to the affected page. Check that it appears and clears without
  reloading. An issue only the user can fix appears at the first check. Others appear after ten
  minutes. A browser with notices on includes the issue in the notice of waiting cards.
- issue triggers: an agent can ask to hear when a platform issue starts or clears.
- addresses: `/health/ready` reports only nixie's overall status as JSON.

## How a user reaches it

- Open "Tinker" and press "Health" under "Costs and health".
- Open a platform issue from any page to reach the setting or thread it names.

## How to drive it

Make nixie read its disk as nearly full, with no real disk filled. Then set it back.

```wringer
bun verify action disk --state full
bun verify browser goto /health
bun verify browser snapshot --until-text '93% full'
bun verify action disk --state real
bun verify browser goto /health
bun verify browser snapshot --until-no-text '93% full'
```

Turn the sandbox host off with `action sandbox-host --state off`, and open the page again. The page
names the host and its reason, even while nixie is paused. Set the host back with `--state on`.

To end one plan's sign-in, follow the [models map](feature-models.md#sign-in-with-a-code-on-local).
Open the warning and find the affected account in "Model providers". Match the issue to that account
and check what happens when you disconnect it.

```wringer
bun verify db query "select c.connection_id,c.provider,h.text from models_connections c left join health_issues h on h.issue_key=c.connection_id where c.retired=0"
```

To see turns that keep failing, make the model's service refuse each request, and send a message:

```wringer
bun verify action model-service --state off
bun verify action post-message --text 'Are the plums ripe?'
```

nixie tries again after 30 seconds, then after twice as long each time. Move the clock past each
wait with `action advance-clock --minutes 2`. From the third failure in a row, look for "Turns" on
the page. To clear it, queue a reply, set the service back with `--state on`, and move the clock
past the next wait.

For a platform issue that shows at once, end a Google sign-in as the [google map](feature-google.md)
says. For one that waits 10 minutes, turn the tool server off as the
[servers map](feature-servers.md) says, and move the clock by 5 minutes 3 times. Turns that keep
failing show one too. In a thread other than the main conversation, its line opens that thread, and
so does its push when nothing else waits. To make the turn give up, leave a reply out of the queue
and press "Retry". To clear the issue, queue a reply and press "Retry".

To have an agent hear of issues, queue this call in the thread, send a message, and look for the
trigger on `/triggers`. Queue a reply for each thread that watches before an issue starts or clears.
The news that an issue cleared can wait 15 minutes after the news that it started.

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"triggers_set","input":{"note":"Look into it.","when":{"on":"health.issue","match":{}}}}]}' --text 'I am watching.'
```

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

- Read the open issues with `db query "select part, text, needs_user from health_issues"`.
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
