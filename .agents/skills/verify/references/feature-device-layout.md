# device-layout

The assistant lays a device's screen out in regions and fills each one with text, a clock or a page.
A region can time out, a layout can be saved under a name, changed and restored, and the model can
preview the screen. A page in a region can load a package the user approved and fetch only what it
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
- package: `device.add_package` waits for the user's approval. Once stored, a page can load the
  package and read the fetch it declared, such as a tide page that shows "Tide 14:05 ripples 7".
- held-region: a `device.region` call that needs approval waits on the approvals page.

## How a user reaches it

- Enrol a screen as a device and switch its screen on, as the `devices` map says.
- Ask in the conversation to lay out the screen, and answer each card on "Proposals".

## How to drive it

Run `up --restart`, enrol the browser as `hall display` and switch its screen on, as the `devices`
map says. `action layout-on-device` sends the user's message and queues the model's turn for each
step; its `--help` lists the steps. Before the next step, wait for the turn to end with
`conversation turn`, passing the message the step sent and the step's `--text` as the reply. The
conversation shows each step's message, and `stream read app` prints it as an `owner_message`
record. Lay the screen out and read the regions:

```wringer
bun verify action layout-on-device --step set --text 'The screen is laid out.'
bun verify conversation turn --message 'Lay out the screen in the hall.' --reply 'The screen is laid out.'
bun verify db query "select region from device_regions order by region"
bun verify action layout-on-device --step save --text 'The layout is saved.'
bun verify conversation turn --message 'Save the layout of the screen in the hall as evening.' --reply 'The layout is saved.'
bun verify db query "select name from device_saved_layouts"
```

For a package, ask for it, approve it as the user would, and show the page that loads it:

```wringer
bun verify action layout-on-device --step install --text 'The package is asked for.'
bun verify conversation turn --message 'Get the ripple counter package approved for the pages.' --reply 'The package is asked for.'
bun verify action layout-on-device --step approve-install --text 'Approved.'
bun verify db query "select name, version from device_packages"
bun verify action layout-on-device --step package --text 'The tide page is up.'
bun verify conversation turn --message 'Put the tide page in the pond of the screen in the hall.' --reply 'The tide page is up.'
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify action layout-on-device --step approve --text 'Approved.'
```

The browser shows the device: read it with `browser snapshot` after each step.

## Gotchas

- Each step acts on the first device enrolled with a code, and expects the layout the step before
  left. The steps depend on each other in the order `set`, `update`, `save`, `change`, `restore`,
  `preview`, `page`, `message`, `install`, `approve-install`, `package`, `approve`. Run
  `up --restart` to begin again at `set`.
- A step sent before the last turn ended mixes up the queued replies, and a later step fails with
  `internal`. Wait for each turn as "How to drive it" says, and run `up --restart` after a mix-up.
- The `set` step's first region lasts 1 minute. Move the clock with
  `action advance-clock --minutes 2` to see it go.
- The approve steps answer as the user would, because the approvals page refuses a device session.
  Say so in `--not-reached` of `done`.
