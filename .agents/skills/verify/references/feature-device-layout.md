# device-layout

The companion builds a widget once, publishes it and places instances in a screen layout. When you
restore a saved layout, check that the same instances appear with their current inputs.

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

- Follow the [devices map](feature-devices.md) to enrol a device and switch its screen on.
- In the conversation, ask the companion to lay out the screen. Answer each card on "Proposals".

## How to drive it

Run `up --restart`. Follow the [devices map](feature-devices.md) to enrol the browser as
`hall display` and switch its screen on. `action layout-on-device` sends the user's message and
queues the model's turn for each step. Use `--help` to list the steps. Before the next step, run
`conversation turn` until the reply matches the step's `--text`. Lay out the screen and read the
regions.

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
before using `approve`. The server checks the destination at publication and again at placement.

```wringer
bun verify action layout-on-device --step approve --text 'Approved.'
```

## Gotchas

- The command uses the first device enrolled with a code and the state left by earlier steps. Run
  `set` first. Run `restore` after `save`, `message` after `page`, `package` after `install`, and
  `approve` after `package`. You can skip other steps, as the examples skip `update` and `change`.
  Run `up --restart` to begin again at `set`.
- Wait for each turn to end before sending the next step. Otherwise you mix up the queued replies
  and a later step fails with `internal`. Run `up --restart` if that happens.
- The `set` step's first region lasts 1 minute. Run `action advance-clock --minutes 2` to see it go.
- Use `approve` to answer the card as the user because you cannot open "Proposals" with a device
  session. Report this in `--not-reached` when you run `done`.
