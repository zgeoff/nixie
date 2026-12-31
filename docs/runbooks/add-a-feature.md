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
   operations and workers that write events. Name the operations that read them.
2. For a kind of event the story can't write, give the reason in `UNWRITTEN_KINDS`.
3. Run `bun run stores:save` to run the whole story and record one line per shape in `shapes.txt`.
   The command records shapes only from events that still have their payloads.
4. Look in `apps/nixie/saved-stores/` for numbered folders, such as `0001`. Review the diff there as
   the matching section below says, then commit it with the feature.

### Before the first saved store

With no numbered folder, the command rewrites `shapes.txt` with only the shapes the story writes now
and saves no store. Save store `0001` only when the user asks for it, never as part of adding a
feature.

Review each removed line, because the tests catch only some of them. A test fails when the last line
of a kind goes while a projection or a worker still names that kind, unless `UNWRITTEN_KINDS` gives
a reason. No test fails when another line of the kind remains, or when no projection or worker names
the kind. Find out why the line went:

- **The story no longer reaches that case.** Restore that part of the story and run the command
  again.
- **You changed the event.** Compare the removed line with the added line of the same kind, and
  check that they differ only as you intended. An installed nixie can still hold the old shape, and
  no saved store tests it. Follow the Database section of [`AGENTS.md`](../../AGENTS.md) to add an
  event migration that gives old events the new shape.
- **You removed the event or one of its cases.** Check that nixie can still open and rebuild a store
  that holds the old events. If you meant to remove the last line of a kind that a projection or a
  worker still names, give the reason in `UNWRITTEN_KINDS`. Give no reason for a kind that neither
  names, because the test rejects it.

### After the first saved store

Once a numbered folder exists, the command only adds. When the story writes a new shape, expect
added lines in `shapes.txt` and one new numbered folder, which holds the store of each story part
that wrote a new shape. Otherwise, expect no changes. Restore any line or saved store that the diff
shows as removed.

Use the saved-store test to check that the current code can reopen each numbered store, rebuild its
projections and return the recorded answers. The test covers the event histories and reads saved in
those stores.
