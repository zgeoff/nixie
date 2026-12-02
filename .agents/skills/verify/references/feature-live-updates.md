# live-updates

- [Journey](#journey): open the conversation page, pause and resume nixie from the host, and see
  each change arrive over the stream that is already open.
- [End state](#end-state): what the page shows without a reload, what the database holds, and how
  many live streams the browser opened.

Each tab of the web client holds one live stream. When nixie pauses, the stream tells the tab, which
reads the pause again and shows the banner "nixie is paused" with no reload. Run this journey on
`local` and on `preview`.

A tab that opens its stream reads every topic again, on its first open and on each reconnect. So a
banner that changes proves a live event only while the stream stays open. On `local`, `live opens`
counts the live streams the browser opened. When the count stays the same from the first banner to
the second pause, the resume and the second pause reached the tab over its open stream. The first
pause can land while the stream is still opening, so the first pause only waits until the stream is
open.

`live opens` reads the `local` harness, so the journey skips each `live opens` line on `preview`.
There the banner shows only that the tab heard of each change. Add a line to your reply that the
count went unchecked on `preview`.

Keep one tab in front for the whole journey, and never switch tabs. A tab that comes to the front
opens its stream again, which moves the count. `bun verify action pause-from-host` runs
`nixie pause` on the host, a second client of the same nixie, so the one tab waits in front.

Start with nixie running. When an earlier journey left it paused, press "Resume nixie" on the
conversation page first.

## Journey

1. Record the next commands under this feature, sign the browser in, and open the conversation page.
   Nothing is paused yet.

   ```bash
   bun verify use --feature live-updates
   bun verify sign-in
   bun verify browser goto /
   bun verify browser snapshot --until-text 'button "Send"' --until-no-text 'region "nixie is paused"'
   bun verify db query "select count(*) as paused from nixie_pause" --expect-data '{"rows":[{"paused":0}]}'
   ```

2. Pause nixie from the host, resume it, and pause it again, each time with no reload. On `local`,
   keep the count of streams after the first banner, and check it is the same after the second
   pause: when it differs, the tab opened its stream again, so the banner proves no live event.

   ```bash
   bun verify action pause-from-host --state paused
   bun verify browser snapshot --until-text 'region "nixie is paused"'
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     OPENED=$(bun verify live opens --min-opened 1 --get opened)
   fi
   bun verify action pause-from-host --state running
   bun verify browser snapshot --until-text 'button "Send"' --until-no-text 'region "nixie is paused"'
   bun verify db query "select count(*) as paused from nixie_pause" --expect-data '{"rows":[{"paused":0}]}'
   bun verify action pause-from-host --state paused
   bun verify browser snapshot --until-text 'region "nixie is paused"'
   bun verify db query "select cause from nixie_pause" --expect-data '{"rows":[{"cause":"owner"}]}'
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify live opens --opened "$OPENED"
   fi
   ```

3. Resume nixie, so the next journey starts running:

   ```bash
   bun verify action pause-from-host --state running
   bun verify browser snapshot --until-text 'button "Send"' --until-no-text 'region "nixie is paused"'
   bun verify db query "select count(*) as paused from nixie_pause" --expect-data '{"rows":[{"paused":0}]}'
   ```

## End state

- After the second pause from the host, the page shows the banner "nixie is paused" with no reload,
  and `nixie_pause` holds one row with `cause` `owner`.
- After each resume from the host, the page shows no banner, and `nixie_pause` holds no row.
- On `local`, the count of live streams the browser opened is the same after the second pause as
  after the first.
