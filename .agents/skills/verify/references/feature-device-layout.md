# device-layout

The companion builds a widget once, publishes it and places instances in a screen layout. A saved
layout refers to the instances, so you see their current inputs when you restore it.

## Sub-features

- set: The companion publishes a card and places three instances with different inputs.
- update: Change one instance's text and check that the others keep their inputs.
- timeout: The first placement disappears after a minute.
- save-restore: Save the layout, update a card, change the grid and restore the saved layout.
- preview: The companion gets a picture of the screen.
- page: A widget receives a transient message. Reload the page to check that it starts fresh.
- package: The companion installs a package and declares a data source for the widget.
- held-region: The user can approve a publication or a placement that needs a decision.

## How a user reaches it

- Enrol a screen as a device and switch its screen on, as the [devices map](feature-devices.md)
  says.
- Ask in the conversation to lay out the screen, and answer each card on "Proposals".

## How to drive it

Run `up --restart`, enrol the browser as `hall display` and switch its screen on, as the
[devices map](feature-devices.md) says. `action layout-on-device` sends the user's message and
queues the model's turn for each step; its `--help` lists the steps. Before the next step, wait for
the turn to end: read `conversation turn` until its records hold the step's `--text` as the reply.
Lay the screen out and read the regions:

```wringer
bun verify action layout-on-device --step set --text 'The screen is laid out.'
bun verify conversation turn
bun verify db query "select region from device_regions order by region"
bun verify action layout-on-device --step save --text 'The layout is saved.'
bun verify conversation turn
bun verify db query "select name from device_saved_layouts"
```

Run the `update`, `change` and `restore` steps in order. After restoring, use `browser snapshot` to
check that the three regions are back and the note still shows the updated text.

Use the `page` step to place the listener, then `message` to send it a greeting. Check the screen
before and after reloading it.

```wringer
bun verify browser snapshot --until-text 'Got hello'
bun verify browser goto /device
bun verify browser snapshot --until-text Waiting
```

To check a package, run `install` and then `package`. Check the conversation for an approval request
before using `approve`. Publication and placement each check the destination.

```wringer
bun verify action layout-on-device --step approve --text 'Approved.'
```

## Gotchas

- Each step acts on the first device enrolled with a code, and works on what earlier steps left. Run
  `set` first. Run `restore` after `save`, `message` after `page`, `package` after `install`, and
  `approve` after `package`. Skip any other step as you like, as the blocks above skip `update` and
  `change`. Run `up --restart` to begin again at `set`.
- A step sent before the last turn ended mixes up the queued replies, and a later step fails with
  `internal`. Wait for each turn as "How to drive it" says, and run `up --restart` after a mix-up.
- The `set` step's first region lasts 1 minute. Run `action advance-clock --minutes 2` to see it go.
- The "Proposals" page refuses a device session, so the approve step answers the card as the user.
  Say so in `--not-reached` of `done`.
