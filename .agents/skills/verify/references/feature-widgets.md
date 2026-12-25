# widgets

The assistant writes small pages, called widgets, and lays them out on a screen. The user taps one,
and the assistant hears it.

## Sub-features

- layout: a screen is split into regions, and each region shows one instance of a widget with its
  own inputs.
- change: new inputs reach an open page at once, with no reload.
- tap: a page sends an event. An event sent with `wake: true` starts a turn, and any other waits for
  the next turn.
- saved-layout: the assistant saves a layout under a name, and puts it back later.
- widget-row: on `/screens`, each widget opens to its instances, their inputs, where they show, and
  its files as text.
- forget: a retired widget has "Forget", then "Forget it for good".
- site: publishing a widget that fetches from a site asks first, with the address and how often on
  the card.
- package: the assistant adds an npm package for its widgets. Can't be driven: the test build has no
  image that unpacks one.

## How a user reaches it

- Look at a wall screen, or open "Screen" in the main navigation.
- Open "Screens" in the main navigation, under "Widgets".

## How to drive it

Start fresh, because a second sign-in as `hallway tablet` adds an ID to both names. Sign in, and
name the user's own browser in the calls, because it is a screen too. Write a widget, publish it and
place it:

```wringer
bun verify action script-reply --text 'The tides are up.' --tool-calls '{"calls":[{"name":"screens_list","input":{}},{"name":"screens_write_widget","input":{"name":"Tides","manifest":{},"put":[{"path":"index.html","text":"<h1 id=port></h1><button id=go>Refresh</button><script>const draw = () => { port.textContent = nixie.inputs.port }; draw(); nixie.onInputsChanged(draw); go.onclick = () => nixie.send(`refresh`, {}, { wake: true })</script>"}]}},{"name":"screens_publish_widget","input":{"widgetID":{"from":"screens_write_widget","field":"widgetID"},"revision":1}},{"name":"screens_add_instance","input":{"widgetID":{"from":"screens_write_widget","field":"widgetID"},"name":"Harbour","inputs":{"port":"North"}}},{"name":"screens_set_layout","input":{"screenID":{"from":"screens_list","where":{"name":"hallway tablet"},"field":"screenID"},"columns":["1fr"],"rows":["1fr"],"regions":[{"region":"main","column":1,"row":1}]}},{"name":"screens_place","input":{"screenID":{"from":"screens_list","where":{"name":"hallway tablet"},"field":"screenID"},"region":"main","instanceID":{"from":"screens_add_instance","field":"instanceID"}}}]}'
bun verify action post-message --text 'Put the tides on my screen.'
bun verify browser goto /my-screen
bun verify browser snapshot --until-text 'North'
```

Queue the reply to the tap before you press "Refresh" in the page, by its ref, because no other
locator looks inside a page. Read what the assistant heard with `model input`. To change the open
page, queue `screens_set_inputs` with `"merge":{"port":"South"}`.

To bring a layout back, queue `screens_save_layout` with a `name`, then clear the layout, then queue
`screens_restore_layout` with the `layoutID` that the save gave.

To be asked about a site, publish a widget whose manifest holds
`"sources":[{"url":"https://tides.example/buoy.json"}]`, and open `/approvals`. Its card names the
address and has "Publish".

To forget the widget, queue calls that clear the layout with `screens_set_layout` and
`"clear":true`, then retire the instance and the widget with `screens_retire`. Open `/screens`,
press the widget's name, "Forget", then "Forget it for good".

## Gotchas

- The skill `screens:widgets` starts switched off. Once the user switches it on at `/skills`, nixie
  holds back a widget's first write until the assistant has read the skill in the same conversation.
  Queue a `skills_read` call with that name first.
- An approval starts a turn of its own. Queue a reply for it, and wait for that turn before you send
  the next message, or one turn takes both.
- Before you retire an instance, take it off every screen and remove every saved layout that holds
  it, or nixie refuses. Retire each instance of a widget before the widget.
