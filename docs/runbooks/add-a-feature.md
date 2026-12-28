# Add a feature to the standard distribution

Start with one operation that the user can try. Decide who can call it before you expose it to the
assistant. Read [Features and operations](../architecture/server/features.md) for the boundary
between a feature and the distribution.

## Connect the feature

1. Create a private workspace package in `modules/`. Follow the
   [package boundaries](../architecture/code-layout.md#edges). Declare the operation and the events
   that record its effects in the feature.
2. Add the package to `apps/nixie/package.json`. In `apps/nixie/src/start/`, add the feature to the
   list in `build-nixie-features.ts`. Supply its connections to other features there.
3. Give each operation installed at startup a row in `build-nixie-capabilities.ts` in the same
   folder. Include `you` for the user, `conversation` for the conversation and `tasks` for tasks
   that need it. Expect startup to refuse a missing row. For operations the feature discovers later,
   choose the callers through the feature's `usableBy` setting.
4. Run `bun install`, then `bun run package-map`, `bun run schema:revisions` and
   `bun run contract:operations`. Check the lockfile, package map, migration list and web operations
   for the additions you intended.
5. If you changed the API contract, run `bun run contract:snapshot`. Check the diff for a caller
   that would break.

## Check what the assistant can use

Give the assistant a request that needs the operation in a test with the assistant test host in
`apps/nixie/src/loop/test-utils/`. Check that the model can find the tool. If the tool needs to
appear on the first request, include it in `STARTS_LOADED` in `apps/nixie/src/loop/constants.ts` and
check that request too. See [which tools the model can use](../architecture/assistant/tools.md).

## Keep the history readable

1. In `apps/nixie/src/saved-stores/test-utils/`, add a story to `STORY_PARTS` that exercises the
   operations and workers that write events. Name the operations that read them.
2. For a kind of event the story can't write, give the reason in `UNWRITTEN_KINDS`.
3. Look in `apps/nixie/saved-stores/` for numbered folders, such as `0001`. They decide what the
   next step writes.
4. Run `bun run stores:save`. It runs the whole story and records the shape of each event in
   `shapes.txt`, one line per shape.
5. Review the changes in `apps/nixie/saved-stores/` as the section below for your case says. Commit
   them with the feature.

### Before the first saved store

While there is no numbered folder, the command replaces every line of `shapes.txt` with the shapes
the story writes now. It saves no store. Save store `0001` only when the user asks for it, never as
part of adding a feature.

Review each removed line in the diff. The story's tests fail when `shapes.txt` lacks a shape the
story writes, but not when the story stops writing one. Find out why the line went:

- **The story no longer reaches that case.** Restore the part of the story that wrote it, then run
  the command again.
- **You changed the event.** Look for an added line of the same kind, and check that the two differ
  only as you intended. An installed nixie can still hold events of the old shape, and no saved
  store tests them. Check that the projections and workers that read the event still accept the old
  shape.
- **You removed the event or one of its cases.** Check that nixie can still open and rebuild a store
  that holds the old events.

### After the first saved store

Once a numbered folder exists, the command keeps every line of `shapes.txt` and every saved store.
When the story writes a new shape, the command adds its line. It also saves the store of each story
part that wrote a new shape, in the next numbered folder. When there is no new shape, it changes
nothing.

Expect only added lines and one new folder in the diff. The command never removes a line here, so
restore any line that is missing. A test opens every saved store with the current code, rebuilds its
projections and compares the answers with the saved ones. If an older store fails that test, the
current code no longer reads it as it did when the store was saved.
