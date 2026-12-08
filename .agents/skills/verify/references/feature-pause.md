# pause

The user can pause nixie from the host with `nixie pause`, or from the page. While nixie is paused,
no task takes a new step. Each open tab of the web client hears of the pause over its live stream,
and shows a banner with no reload.

## Sub-features

- banner: every page shows the region "nixie is paused", with who paused it and since when, "No task
  takes a new step until you resume it.", and a "Resume nixie" button.
- live: the banner comes and goes in an open tab when the host pauses or resumes nixie, with no
  reload.
- resume: "Resume nixie" on the banner, or `nixie resume` on the host, ends the pause.
- pause-from-page: the tasks page has a "Pause nixie" button.

## How a user reaches it

- On the host, run `nixie pause` or `nixie resume`.
- On the tasks page, press "Pause nixie". On any page, press "Resume nixie" on the banner.

## How to drive it

Open a page, then pause nixie from the host, which is a second client of the same nixie. Read the
banner, the stored pause, and how many live streams the browser opened:

```wringer
bun verify browser goto /
bun verify action pause-from-host --state paused
bun verify browser snapshot --until-text 'region "nixie is paused"'
bun verify db query "select cause from nixie_pause"
bun verify live opens --min-opened 1
```

Resume from the host, or press "Resume nixie" on the page, and check that the banner goes and the
table empties:

```wringer
bun verify action pause-from-host --state running
bun verify browser snapshot --until-no-text 'region "nixie is paused"'
bun verify db query "select count(*) as paused from nixie_pause"
```

- To show that a change reached the tab over its open stream, read `live opens` before and after the
  change: the same count means the tab got no new stream.

## Gotchas

- A tab that comes to the front, a reload and a `goto` each open a new live stream, so the count
  moves. Keep one tab in front, and don't reload between the two reads.
- The first pause can land while the stream is still opening. Count from the first banner.
- Resume nixie before you hand the run to another feature: a paused nixie takes no turn.
- `live opens` reads the test build, so it runs on `local` only. On `preview`, judge the banner
  alone.
