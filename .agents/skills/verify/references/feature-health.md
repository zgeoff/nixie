# health

The user opens `/health` to read how their plan sign-ins and their backups stand, and which part of
nixie isn't ready.

## Sub-features

- plan sign-ins: under "Models", each plan that the user connected, with "signed in" or "needs a new
  sign-in". With none, "No plan is signed in."
- backup: under "Backups", when the last good backup was, or that none has reached storage. With
  backups off, "Off: this nixie keeps no backups."
- not ready: each part that isn't ready, with its reason, under the heading "Not ready". The heading
  is gone while every part is ready. A backup or model part puts its line after its reason.
- addresses: `/health/ready` answers one word to whatever runs nixie, and never names a part.

## How a user reaches it

- Press "Health" in the main navigation.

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

For the backup line, start the test build with `NIXIE_VERIFY_BACKUPS=1`. Read "No backup has reached
storage yet." Then run `action ship-backup`, as the [backups map](feature-backups.md) says, and open
the page again for the time of the last good backup.

To see a late backup, start the test build with the same variable. Ship nothing, and move the clock
past two hours:

```wringer
bun verify action advance-clock --minutes 125
bun verify browser goto /health
bun verify browser snapshot --until-text 'No backup was received for two intervals'
```

To see turns that keep failing, make the model's service refuse each request, and send a message.
nixie tries again after 30 seconds, then after twice as long each time, so move the clock between
the tries. The page names "Turns" from the third failure in a row:

```wringer
bun verify action model-service --state off
bun verify action post-message --text 'Are the plums ripe?'
```

Queue a reply, set the service back with `--state on`, and move the clock once more. The part goes
once the model answers. A task that keeps failing never shows here.

To see each part as not checked yet, restart nixie on the same store with
`action advance-clock --minutes 1 --off`, and open the page at once.

To see a damaged store, overwrite the page of an index that no start reads, such as
`notebook_links_to`, in the file that `up` prints as `db`. Restart nixie the same way. The page
names "Store", and `/health/ready` answers `unready`. Only `up --restart` or `action reset-data`
gives a whole store again.

## Gotchas

- After a change, open the page again with `browser goto /health` until it shows the change, because
  the page never reads on a timer. nixie checks each part about twice a minute.
- When nixie gives no answer, or says that it is stopping, the web client tries the read again for
  at least eight minutes. Meanwhile a banner says "nixie is out of reach." or "nixie is stopping or
  restarting." A page that you just opened says "Reading the health…". A page that had loaded keeps
  its old report when you return to the tab. Once the tries end, both say that the health did not
  load.
- When nixie is still starting, or a proxy answers 502, the web client tries the read once more,
  after about a second. Then the page says that the health did not load. No banner shows.
- Each part shows as not checked yet for a moment after nixie starts. The store, the backups and the
  models take a second or more, and nixie checks the three again each second until then.
- Read `/health/ready` with `http request --endpoint web --path /health/ready`. Without the
  endpoint, the request goes to the harness and gets a 404.
- Set the disk and the sandbox host back before you check another feature. Both stay as you set them
  when nixie restarts.
