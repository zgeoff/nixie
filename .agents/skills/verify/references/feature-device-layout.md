# device-layout

The assistant lays a device's screen out in regions and fills each one with text, a clock or a page.
A region can time out, a layout can be saved under a name, changed and restored, and the model can
preview the screen. A page in a region can load an installed package and fetch only what the package
declared. A region call that needs the user's answer waits on a card.

## Sub-features

- set: `device.layout` splits the screen into named regions, such as `pond`, `note` and `clock`, and
  fills them. A region can last a set time.
- update: the model replaces the text of one region, and the others stay.
- timeout: a region with a time limit empties once the time passes.
- save-restore: the model saves a layout under a name, such as `evening`, lays the screen out again,
  and restores the saved one.
- preview: the model gets a picture of the screen.
- page: the model shows a page in a region and sends it a message. The page answers in the region.
- package: the model installs a package with `device.add_package`, which the starter rules allow
  without a card. A page can then load the package and fetch what the package declared, such as a
  tide page that shows the tide.
- held-region: a `device.region` call that needs approval waits on the "Proposals" page.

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

To check a package, install it and show the page that loads it. The tide page's `device.region` call
waits for an answer, so queue the model's reply with `action script-reply`, then answer the call
with the `approve` step:

```wringer
bun verify action layout-on-device --step install --text 'The package is installed.'
bun verify conversation turn
bun verify db query "select name, version from device_packages"
bun verify action layout-on-device --step package --text 'The tide page is up.'
bun verify conversation turn
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify action layout-on-device --step approve --text 'Approved.'
```

The browser shows the device: read it with `browser snapshot` after each step.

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
