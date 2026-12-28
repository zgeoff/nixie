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
3. Run `bun run stores:save`. Review and commit the changes in `apps/nixie/saved-stores/` with the
   feature.
