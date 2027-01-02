# health

The user opens `/health` to read how their plan sign-ins stand, and which part of nixie isn't ready.
Every page also shows each platform issue, which is something nixie can't do until it is fixed.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- On Health, check plan sign-ins under "Models". A provider that refused a key or ended a sign-in
  appears under "Not ready". Check that nixie omits the user's account name from the warning because
  the warning can appear on a locked screen.
- Under "Not ready", check which parts need attention. When all parts are ready, that heading
  disappears.
- platform issues: a line on every page for each one, which opens the page that fixes it. It shows
  and goes without a reload. One that only the user can fix shows at the first check, and any other
  after 10 minutes. A browser with notices on gets it in the notice of waiting cards.
- issue triggers: an agent can set a trigger for platform issues, and then hears when one starts and
  clears.
- addresses: `/health/ready` answers one word to whatever runs nixie, and never names a part.

## How a user reaches it

- Press "Health" in the main navigation.
- Read the line for a platform issue on any page, and press it.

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
- After a change, open the page again with `browser goto /health` until it shows the change, because
  the page never reads on a timer. nixie checks each part about twice a minute.
- When nixie gives no answer, or says that it is stopping, the web client tries the read again for
  at least eight minutes. Meanwhile a banner says "nixie is out of reach." or "nixie is stopping or
  restarting." A page that you just opened says "Reading the health…". A page that had loaded keeps
  its old report when you return to the tab. Once the tries end, both say that the health did not
  load.
- When nixie is still starting, or a proxy answers 502, the web client tries the read once more,
  after about a second. Then the page says that the health did not load. No banner shows.
- Each part shows as not checked yet for a moment after nixie starts. The store and the models can
  stay so for a second or more, and nixie checks the two again each second meanwhile.
- Read `/health/ready` with `http request --endpoint web --path /health/ready`. Without the
  endpoint, the request goes to the harness and gets a 404.
- Set the disk, the sandbox host and the model's service back before you check another feature. Each
  stays as you set it when nixie restarts.
