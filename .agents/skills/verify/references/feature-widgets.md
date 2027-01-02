# widgets

The assistant writes small pages, called widgets, and lays them out on a screen. The user taps one,
and the assistant hears it.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- layout: a screen is split into regions, and each region shows one instance of a widget with its
  own inputs.
- change: new inputs reach an open page at once, with no reload.
- tap: a page sends an event. An event sent with `wake: true` starts a turn, and any other waits for
  the next turn. The event reaches the thread that placed the page or, when the user placed the
  page, the thread that published the widget. With neither, no thread hears it.
- saved-layout: the assistant saves a layout under a name, and puts it back later.
- widget-row: on `/widgets`, search by widget or instance name. Open a widget to inspect its files
  and check each instance's inputs and where it appears.
- preview: the user can draw a static picture of a revision without changing any display.
- forget: the user can erase a retired widget, its instances and its private previews.
- site: by default, nixie asks for approval when the assistant publishes a widget that fetches from
  a site and again when it places the widget. Each card shows the address and, for a private source,
  the network range.
- draft: the assistant gets a picture of a widget that isn't published, with the errors that its
  page threw.
- package: the assistant adds an npm package for its widgets, which asks first. nixie refuses one
  that is too big or that the registry doesn't have.

## How a user reaches it

- Look at a wall display or open "This browser's screen" in Tinker.
- Open "Widgets" in Tinker or follow "Widgets" from "All screens".

## How to drive it

Start fresh and sign in once. When two screens share a name, nixie adds an ID to both names. Use the
signed-in browser as the screen. On `local`, keep `hallway tablet` in both `where` clauses below. On
`preview`, replace it with `Preview browser` in both. Queue
`--skill-read '{"names":["screens:widgets"]}'` before the widget write, and send a message to let
the assistant read the skill. Then write, publish and place the widget.

```wringer
bun verify action script-reply --text 'The tides are up.' --tool-calls '{"calls":[{"name":"screens_list","input":{}},{"name":"screens_write_widget","input":{"name":"Tides","manifest":{},"put":[{"path":"index.html","text":"<h1 id=port></h1><button id=go>Refresh</button><script>const draw = () => { port.textContent = nixie.inputs.port }; draw(); nixie.onInputsChanged(draw); go.onclick = () => nixie.send(`refresh`, {}, { wake: true })</script>"}]}},{"name":"screens_publish_widget","input":{"widgetID":{"from":"screens_write_widget","field":"widgetID"},"revision":1}},{"name":"screens_add_instance","input":{"widgetID":{"from":"screens_write_widget","field":"widgetID"},"name":"Harbour","inputs":{"port":"North"}}},{"name":"screens_set_layout","input":{"screenID":{"from":"screens_list","where":{"name":"hallway tablet"},"field":"screenID"},"columns":["1fr"],"rows":["1fr"],"regions":[{"region":"main","column":1,"row":1}]}},{"name":"screens_place","input":{"screenID":{"from":"screens_list","where":{"name":"hallway tablet"},"field":"screenID"},"region":"main","instanceID":{"from":"screens_add_instance","field":"instanceID"}}}]}'
bun verify action post-message --text 'Put the tides on my screen.'
bun verify browser goto /my-screen
bun verify browser snapshot --until-text 'North'
```

Open `/widgets`. In "Search widgets", type `Harbour`. Open "Tides" and check its placement. Open
"index.html" to read the source of the refresh button. When the formatting changes, use "Show
original" to compare it with the text you wrote.

Opening a widget leaves it undrawn. Choose "Harbour" under "Preview inputs" and press "Preview".
Without a renderer, look for the reason the picture is missing. With a renderer, check the picture
for the port name. Change the inputs and check that the previous picture disappears. Return to
`/my-screen` before the tap check.

Queue the reply to the tap before you press "Refresh" in the page, by its ref, because no other
locator looks inside a page. Read what the assistant heard with `model input`. To change the open
page, queue `screens_set_inputs` with `"merge":{"port":"South"}`.

Press "Refresh" at least seven times within the same hour. Queue a reply before each press and wait
for the turn to finish before pressing again. Check the model input for the event from the last
press.

To bring a layout back, queue `screens_save_layout` with a `name`, then clear the layout, then queue
`screens_restore_layout` with the `layoutID` that the save gave.

To be asked about a site, publish a widget whose manifest holds
`"sources":[{"url":"https://tides.example/buoy.json"}]`, and open `/approvals`. Its card names the
address and has "Publish".

On `local`, run `bun verify action tool-server` and copy `widgetURL` for the disposable HTTP source.
Add that URL to the widget's manifest with `"within":"127.0.0.1/32"` and set `refreshMinutes` to 5.
Call `nixie.data(url)` and display the temperature from `JSON.parse(reply.body)`. Update the display
in the `nixie.onData` handler. Publish and place the widget in separate turns. Check the origin and
network range on each card before approving. Open the screen and check whether the temperature
changes after a refresh. Check whether the refresh raised another card.

To preview a draft or add a package, start the test build with `NIXIE_VERIFY_DRAW=1`, which needs
Docker. Read `screens:widgets` in the conversation before the first write. Write a widget that
throws and preview it. In the input to the next model request for that turn, look for the error
beside the preview image:

```wringer
bun verify action script-reply --text 'The buoy page is broken.' --tool-calls '{"calls":[{"name":"screens_write_widget","input":{"name":"Buoy","manifest":{},"put":[{"path":"index.html","text":"<h1>Buoy</h1><script>throw new Error(`the buoy is missing`)</script>"}]}},{"name":"screens_preview_widget","input":{"widgetID":{"from":"screens_write_widget","field":"widgetID"}}}]}'
bun verify action post-message --text 'Try the buoy page.'
bun verify browser goto /
bun verify browser snapshot --until-text 'The buoy page is broken.'
bun verify model input
```

A stand-in for the npm registry holds one invented package, `tide-ink`. Version 1.0.0 writes a text
in blue, and version 2.0.0 is too big. Queue the call, then the reply for the turn that your answer
starts, and answer the card:

```wringer
bun verify action script-reply --text 'I asked for the ink.' --tool-calls '{"calls":[{"name":"screens_add_package","input":{"name":"tide-ink","version":"1.0.0"}}]}'
bun verify action post-message --text 'Add the ink.'
bun verify action script-reply --text 'The ink is here.'
bun verify browser goto /approvals
bun verify browser click --role button --name 'Add the package tide-ink'
bun verify browser click --role button --name Add
bun verify browser goto /
bun verify browser snapshot --until-text 'The ink is here.'
```

Read what came of it with `bun verify model input`. Then preview a widget whose manifest holds
`"packages":["tide-ink@1.0.0"]`. Its page loads `packages/tide-ink@1.0.0/dist/tide-ink.js`, and
calls `tideInk(element, text)`.

To forget the widget, queue calls that clear the layout with `screens_set_layout` and
`"clear":true`, then retire the instance and the widget with `screens_retire`. Open the widget on
`/widgets`. Choose "Forget" from its three-dot menu. Check the instance names before pressing
"Forget it for good".

## Gotchas

- Each successful "Preview" or "Redraw" saves a private PNG with the widget, outside Files and
  Images. "Retry picture" reopens the same file. The widget can't fetch live data in a preview.
- When a newer draft exists, choose "Draft" or "Published" before previewing. The selection applies
  to both the picture and the source files.
- The skill `screens:widgets` starts on. If the assistant tries to write or edit a widget before
  reading the skill, nixie shows the instructions and the assistant must retry the call.
- An approval starts a turn of its own. Queue a reply for it, and wait for that turn before you send
  the next message, or one turn takes both.
- Before you retire an instance, take it off every screen and remove every saved layout that holds
  it, or nixie refuses. Retire each instance of a widget before the widget.
