# pause

The user can pause nixie from any page. While nixie is paused, no task takes a new step, and every
page shows a banner.

## Sub-features

- pause: while nixie is not paused, every page has a "Pause nixie" button.
- banner: while nixie is paused, every page shows the region "nixie is paused", with who paused it
  and since when, that no task takes a new step, and a "Resume nixie" button.
- resume: "Resume nixie" on the banner ends the pause, and the work that waited goes on.
- live: a pause from another device or from the host shows on every open page with no reload.

## How a user reaches it

- On any page, press "Pause nixie", then "Resume nixie" on the banner.

## How to drive it

Pause nixie, and read the banner and the stored pause:

```wringer
bun verify browser goto /
bun verify browser click --role button --name 'Pause nixie'
bun verify browser snapshot --until-text 'region "nixie is paused"'
bun verify db query "select reason, since_ms from kernel_holds where subject_id = 'everything'"
```

To see a task wait, queue a reply that creates a task before you pause, as the
[triggers map](feature-triggers.md) says, move the clock past its time while nixie is paused, and
read the task with `bun verify task`. Resume nixie, and read that the banner goes, the pause row is
gone and the task runs:

```wringer
bun verify browser click --role button --name 'Resume nixie'
bun verify browser snapshot --until-no-text 'region "nixie is paused"'
bun verify db query "select reason, since_ms from kernel_holds where subject_id = 'everything'"
```

To pause nixie from its host while a page is open, take `data.endpoints` from `bun verify status`,
and run `NIXIE_DATA_PATH=<db> bun <cli> pause` with its `db` and `cli`. Run `resume` and the `task-`
commands the same way.

## Gotchas

- A message you send while nixie is paused waits unread, until you resume nixie or press "Resume" on
  the conversation. Its turn then takes the next plain reply in the queue. Send none while a reply
  waits for the task's report.
- Resume nixie before you check another feature: a paused nixie takes no task step.
