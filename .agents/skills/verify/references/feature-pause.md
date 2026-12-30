# pause

The user can pause nixie from any page. While nixie is paused, turns wait and every page shows a
banner.

## Sub-features

- pause: while nixie is not paused, every page has a "Pause nixie" button. On a narrow screen, such
  as a phone, the button is in "Menu".
- banner: while nixie is paused, every page shows the region "nixie is paused", with the time the
  pause began and a "Resume nixie" button. After a restore, it says that the restore paused nixie.
- resume: "Resume nixie" on the banner ends the pause, and the work that waited goes on.
- live: a pause from another device or from the host shows on every open page with no reload.

## How a user reaches it

- On any page, press "Pause nixie", then "Resume nixie" on the banner. On a narrow screen, such as a
  phone, open "Menu" to find "Pause nixie".

## How to drive it

Pause nixie, and read the banner and the stored pause. On a narrow screen, press "Menu" before
"Pause nixie":

```wringer
bun verify browser goto /
bun verify browser click --role button --name 'Pause nixie'
bun verify browser snapshot --until-text 'region "nixie is paused"'
bun verify db query "select reason, since_ms from kernel_holds where subject_id = 'everything'"
```

To see a turn wait, queue a reply and post a message while nixie is paused. Resume nixie and wait
for the reply in that thread. The banner and the stored pause go away.

```wringer
bun verify browser click --role button --name 'Resume nixie'
bun verify browser snapshot --until-no-text 'region "nixie is paused"'
bun verify db query "select reason, since_ms from kernel_holds where subject_id = 'everything'"
```

To pause nixie from its host while a page is open, take `data.endpoints` from `bun verify status`,
and run `NIXIE_DATA_PATH=<db> bun <cli> pause` with its `db` and `cli`. Run `resume` the same way.

## Gotchas

- Resume nixie before checking another feature. Waiting messages take the next queued replies.
