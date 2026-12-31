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
   folder. Use `you` for the user, `conversation` for agents in threads and `calls` for agents on
   calls. If an operation needs a browser or belongs to one kind of work, grant access only to
   callers that can use it. Expect startup to refuse a missing row. For operations the feature
   discovers later, choose the callers through the feature's `usableBy` setting.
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
   operations and workers that write events. Name the operations that read them. When part of an
   answer comes from nixie's code, such as a list of models, name the `fields` to save.
2. For a kind of event the story can't write, give the reason in `UNWRITTEN_KINDS`.
3. Run `bun run stores:save`. It runs the whole story and rewrites `shapes.txt` in
   `apps/nixie/saved-stores/` with one line for each shape the story writes now. It reads shapes
   only from events that still have their payloads.
4. [Review the lines that go](#review-the-lines-that-go) in the diff of `shapes.txt`, then commit it
   with the feature.

### Review the lines that go

Find out why each removed line went, because the tests catch only some of them:

- **The story no longer reaches that case.** Restore that part of the story and run the command
  again.
- **You changed the event.** Compare the removed line with the added line of the same kind, and
  check that they differ only as you intended. An installed nixie can still hold the old shape, so
  [save a store](#save-a-store) that holds it, and keep the projections and workers able to read it.
- **You removed the event or one of its cases.** Check that nixie can still open and rebuild a store
  that holds the old events. If the last line of a kind goes while a projection or a worker still
  names that kind, give the reason in `UNWRITTEN_KINDS`. If neither names it, give no reason. A test
  fails when a reason is missing or not needed.

### Save a store

Each numbered folder in `apps/nixie/saved-stores/`, such as `0001`, holds a store for each story
part that was saved, and the answers that its reads gave. `read-saved-store-issues.test.ts` opens
each store with the current code, rebuilds every projection and compares the answers.

Save a store before you change the shape of an event that a release has written, unless a saved
store already holds that shape. `0001` holds every shape that was in `shapes.txt` when it was saved.

1. Check out the code without your change.
2. Run `bun run stores:save <part>...` with the name of each story part that writes the event, such
   as `bun run stores:save reminders`. Expect: a new numbered folder that holds the stores of those
   parts alone.
3. Commit the folder, then make your change. Expect: the saved-store test passes.

Never replace or remove a `store.db.zst` that is on `main`, because it is the only copy of the
shapes it holds. When you change on purpose what an operation returns, edit the answer in the
store's `reads.json`. The repo is public, so write only invented text in the story.
