# Reusable device widgets

- **Status:** Draft for owner review
- **Work item:**
  [Reuse widgets across device layouts](https://linear.app/zgeoff/issue/GEO-3057/reuse-widgets-across-device-layouts)

The companion can build a small project once, try changes in preview and publish them to every
screen that uses it. You can put the same weather display on two screens, or use two copies with
different locations. A temporary photo or message still takes one `device.show` call.

Upgrading clears previous region contents and saved layouts. Devices stay enrolled. Rebuild layouts
with widgets in place of the old region types.

## Shape

```mermaid
flowchart LR
  author[Companion] --> draft[Working revision]
  draft --> preview[Preview]
  draft --> check[Validate every instance]
  check --> published[Published revision]
  published --> instance[Named instance and inputs]
  layout[Saved layout] -->|region references| instance
  instance --> renderer[Shared renderer]
  preview --> renderer
  renderer --> screen[Screen or preview image]
  screen -->|live events| author
```

A widget definition contains the code. An instance pairs the definition with saved inputs. When you
place one instance in two regions, both regions share the inputs and render separate views.

## Contracts

### Author a project

Use the [private project store](private-storage.md). The companion can start with one HTML file or
edit several files together. The short IDs below are examples.

```js
widget.write({
  name: 'Tide board',
  description: 'Show the next high tide',
  inputs: {
    type: 'object',
    properties: { harbour: { type: 'string' }, high: { type: 'string' } },
    required: ['harbour'],
  },
  events: { refresh: { type: 'object' } },
  files: [{ path: 'index.html', body: '<output></output>' }],
}); // → { widget: "wp5rqaz3gc", revision: "qczhkx0p3w" }
widget.edit({
  widget: 'wp5rqaz3gc',
  revision: 'qczhkx0p3w',
  changes: [{ put: 'index.html', body: '<output>Waiting for a tide</output>' }],
}); // → { revision: "7utcqr2vkc" }
widget.preview({ widget: 'wp5rqaz3gc', inputs: { harbour: 'West Pier' } });
// → { revision: "7utcqr2vkc", errors: [] } with a preview image
widget.publish({ widget: 'wp5rqaz3gc', revision: '7utcqr2vkc' });
// → { published: "7utcqr2vkc" }
```

- A widget project has an entry page, relative files and a manifest for metadata, optional input and
  event schemas, packages, images and declared data sources. Derive the portable manifest from the
  same metadata that the tools edit. Reject two sources for a setting. Use `index.html` by default.
  Accept `entry`, `packages`, `images` and `sources` alongside the metadata in `widget.write`. Use
  the existing page declaration shapes for those three lists. A `widget.edit` change with `metadata`
  replaces the named fields in a new revision, even if no file changed. Validate declared references
  and static imports at publish time. Report a missing dynamically chosen path at render time.
- Create with `widget.write`. To replace a project, supply its ID and current working revision.
  Apply each `widget.edit` batch atomically against that revision. Support changing metadata,
  replacing files, targeted text edits and removing files. For a text edit use
  `{ path, find, replace }` with exactly one literal match. For a binary asset use `{ put, file }`
  with a stored file ID the caller can read. Copy the bytes into the project. To restore a draft,
  pass `{ widget, revision, copyFrom }` to `widget.write` with the current working revision and a
  past revision of the same project.
- Keep drafts out of live regions. Before publishing the expected working revision, check the entry
  page, file references, declarations and all unretired instances, including those off screen. If
  any check fails, list the affected instances and invalid fields. Keep the draft and the prior live
  revision.
- Check the instance inputs and published pointer together at commit. A concurrent input edit must
  be valid for the revision it commits against. Retry a stale publish only after reading the draft.
- Deliver a successful publication as one snapshot. Each connected placement switches revisions
  without mixing old and new files. A returning device reads the latest published revision. Preview
  a past revision and copy it into a new draft to roll back through the same checks.

### Manage instances

```js
widget.instantiate({
  widget: 'wp5rqaz3gc',
  name: 'Pier board',
  inputs: { harbour: 'West Pier' },
}); // → { instance: "vp27cy4q7h" }
widget.set_inputs({ instance: 'vp27cy4q7h', inputs: { high: '18:42' } });
// → { inputs: { harbour: "West Pier", high: "18:42" } }
widget.send({ instance: 'vp27cy4q7h', data: { flash: true } }); // → { sent: 2 }
widget.list(); // → definitions with their IDs, names and draft and published revisions
widget.list({ widget: 'wp5rqaz3gc' }); // → instances with IDs, names and placements
widget.read({ widget: 'wp5rqaz3gc' }); // → manifest, file list and revision IDs
widget.read({ widget: 'wp5rqaz3gc', history: true }); // → past revision IDs, newest first
widget.read({ widget: 'wp5rqaz3gc', revision: 'qczhkx0p3w' }); // → past manifest and files
widget.read({ instance: 'vp27cy4q7h' }); // → definition ID, inputs and placements
widget.preview({ instance: 'vp27cy4q7h' }); // → published view with saved inputs
widget.retire({ instance: 'vp27cy4q7h' }); // → retired or in use with the blocking references
widget.retire({ widget: 'wp5rqaz3gc' }); // → retired or in use with active instance IDs
widget.retire({ widget: 'wp5rqaz3gc', retired: false }); // → restored
widget.retire({ instance: 'vp27cy4q7h', retired: false }); // → restored or incompatible inputs
```

- Defer all ten tools. For a project read, allow a path and revision to fetch one file. Page large
  reads and lists. Resolve names to short IDs before writing references. To rename an instance
  without changing its ID, pass a name to `widget.set_inputs`.
- Instantiate only a published definition. Inputs are a JSON object. Merge top-level keys by
  default. Supply `replace: true` to discard omitted keys. Keep JSON null as a value. Validate the
  final object against the optional schema. A failed update leaves every screen unchanged.
- Update inputs even without a placement. Deliver the current full object on mount or reconnect.
  Return only the count of placements sent a message over the device connection. Count each active
  rendering once. Zero is a valid count. Never queue, replay or infer handling from a send.
- Refuse retirement while a live or saved layout refers to an instance. Keep the source and inputs
  for restoration. To restore a retired instance, revalidate it against the current publication.
  Refuse restoration until its definition is active. Accept replacement inputs with the restore
  request so a retired instance can adopt a changed schema. Restoring a project revision as a draft
  preserves that revision's file IDs and paths.

### Place a widget

```js
device.region({ device: 'dk5gz7v6mb', region: 'harbour', instance: 'vp27cy4q7h' });
// → region now references the instance
device.region({ device: 'dk5gz7v6mb', region: 'harbour', instance: null });
// → region cleared, instance preserved
```

- Keep layout geometry, region backgrounds and timeouts. Saving a layout saves instance references.
  Restoring it uses current inputs and code. Clearing a layout never deletes an instance.
- Return the instance reference from `device.read`. Use `widget.read` for authored content. Replace
  `device.send_to_page` with `widget.send`. Keep whole-screen preview and optional saving.
- Keep `device.show` for temporary text and images. Keep the independent idle scene. A show covers
  the underlying layout without destroying it. A covered widget keeps its local view until unmount.
- Use the
  [shared screen renderer](../../architecture/channels/web-client.md#device-screens-and-previews)
  for live and offline rendering. Widget preview accepts a target size and theme. Preview reports
  errors and uses sample or retained data without waking the conversation or writing live inputs.

### Inside a widget

```js
const output = document.querySelector('output');
function draw(inputs) {
  output.textContent = inputs.high ?? 'Waiting for a tide';
}
draw(nixie.inputs);
nixie.onInputsChanged(draw);
nixie.onMessage((message) => {
  if (message.flash) output.focus();
});
nixie.send('refresh', {}, { wake: true });
```

- Preserve the existing page capabilities for size, declared packages, stored images and declared
  data. Resolve local assets only within the selected revision. Keep the existing page isolation and
  policy checks. Authoring a widget grants no tool access.
- Validate emitted events when an event schema exists. The host supplies the device, region,
  instance and revision. Ignore late events from replaced placements. Keep the existing event wake
  choice. Only a page's explicit event can confirm application-specific handling.
- A rendering owns its local interaction state. Closing it discards that state. An instance consumes
  no execution time when it has no mounted views.

## Constraints

- Check new data destinations under the existing rules when publishing and applying placements. Bind
  the decision to the exact revision and declared destinations. Leave the previous publication in
  place during approval. Check each live request against current policy. Use sample or retained data
  for preview. Never fetch live data from a preview.
- After retiring the definition and detaching every placement, you can choose **Forget project** in
  the client. Show which retired instances will disappear. After confirmation, one transaction
  removes their inputs and all widget pins and starts project erasure. Include managed copies,
  caches and saved previews derived from the project in the erasure plan. Retain independent source
  assets. Warn that exported copies outside nixie remain.

- At upgrade, clear existing region content and saved layouts, including retained page messages.
  Preserve device enrolment, device settings, independent files, stored images and unrelated data.
  Explain the reset before upgrade and require a restorable pre-upgrade backup for rollback.
- Keep old layout payloads out of rebuilt projections after upgrade. Show a clear upgrade notice on
  an incompatible client. An unrenderable region leaves other regions usable.
- Verify with two displays sharing one instance and a third placement with its own inputs. Change an
  input while offline, reject a broken publish, restore a layout and confirm no message replays.

## Decisions

- Start fresh with empty regions and no saved layouts. A local pre-upgrade backup pair works even
  without scheduled backups. Never run this reset during an ordinary widget update.

- A widget occupies one region. The companion authors widgets, including clocks. Ship no catalogue.
- Reference instances independently of a layout so one edit can update several displays.
- Keep projects on the host. A coding agent can work on an explicitly shared project copy.

## Designer's calls and assumptions

- **Use a shallow merge and explicit replacement.** The companion can update a reading without
  resending configuration. Replacing a nested value as a whole keeps updates predictable.
- **Refuse retirement with live references.** Listing the places that use a widget makes the
  consequences visible before a screen changes.

## Builder decides

Choose the manifest encoding, schema subset and size limits, revision cache and transport. Keep the
portable format round-trippable and make schema errors name the offending field.

## Out of scope

Nested widgets, shared widget-managed state, background execution, tool bindings, deployment sync
and a dedicated coding-agent integration.
