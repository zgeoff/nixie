# Compare model requests with v1

Run `bun run comparison` at the repo root to check what nixie sends the model during a scripted
conversation. The test compares those requests against a recording from v1. It uses invented
messages and fixed model replies so a change in the model's answers can't hide a change in what it
saw.

## Read a difference

Compare the prompts, available tools and messages for the step that failed. A tool available for
only part of a step counts differently from one available throughout. A changed message can show up
twice, once with each version's words.

Check the recording in `migration/v1-comparison/src/recording/`. Read `v1-transcript.txt` for the
conversation and `v1-requests.json` for the requests. The comparison ignores differences in release
and model names on status lines, the tool prefix the old harness supplied and certain random IDs. It
can't tell whether an obscured ID refers to the right record.

## Resolve a failure

Check the failure against `migration/v1-comparison/src/comparison/expected-differences.json`. Match
the exact text by its digest and check which steps differ.

- For an unlisted difference, check whether the change was intentional. Fix unexpected behaviour.
  Add the reported digest, steps and reason only for a difference the project maintainer accepts.
- For a listed difference with no match, remove the part if both versions now agree. If the text
  changed, check the revised wording before replacing the digest.
- If you find a completed step from `doneSteps` in an entry, check why the difference remains.
  Correct the behaviour or remove an obsolete entry.

Run `bun run comparison` again. Expect the test to pass. If you change the scripted conversation
itself, update both drivers, the recording and any accepted differences together.

## Record v1 again

Run the following commands from the root of the current checkout. Use a separate writable worktree
for v1. Find the recorded commit on the last line of
`migration/v1-comparison/src/recording/v1-transcript.txt`.

1. If you're changing the script, change both drivers:
   `migration/v1-comparison/recorder/v1-recorder.ts` for v1, and
   `migration/v1-comparison/src/test-utils/run-v2-conversation.ts` for v2.
2. Replace `<recorded_commit>` with that commit. Check it out and install its dependencies.

   ```bash
   git worktree add --detach <v1_checkout> <recorded_commit>
   bun install --cwd <v1_checkout> --ignore-scripts
   ```

3. Record v1. The command copies the v1 driver into the checkout, runs it there, then removes it:

   ```bash
   bun run comparison:record-v1 <v1_checkout>
   ```

   Expect: `Wrote`, with the paths of `v1-transcript.txt` and `v1-requests.json`.

   Then run the same command with `--check` after the path. On a busy machine v1 can log its events
   in another order, so keep the recording only when the check reports no difference. When it
   reports one, record again.

   Expect: `v1 gives the recorded text.`

4. Format `v1-requests.json`, because the formatter rejects the layout that the command writes:

   ```bash
   bunx --no-install oxfmt migration/v1-comparison/src/recording/v1-requests.json
   ```

5. Run `bun run comparison` and [resolve any differences](#resolve-a-failure).
6. Remove the worktree:

   ```bash
   git worktree remove <v1_checkout>
   ```

Commit the drivers, the recording and the expected differences in one change.

## Check the recording

Check that v1 still gives the recorded text at the commit it was recorded from:

1. Read that commit. It's the 40 characters after `Recorded from v1 at` on the recording's last
   line, without the full stop:

   ```bash
   tail -n 1 migration/v1-comparison/src/recording/v1-transcript.txt
   ```

2. Check out that commit in a worktree of its own, and install its dependencies. At any other commit
   the check reports a difference, because the commit's hash is part of the recorded text:

   ```bash
   git worktree add --detach <v1_checkout> <recorded_commit>
   bun install --cwd <v1_checkout> --ignore-scripts
   ```

3. Run the check. It leaves both recorded files as they are. It copies the driver into the checkout
   and removes it afterwards, so it fails on a read-only checkout:

   ```bash
   bun run comparison:record-v1 <v1_checkout> --check
   ```

   Expect: `v1 gives the recorded text.` On a busy machine v1 can log its events in another order,
   and the check then reports a difference. Run it again. A difference that the check reports every
   time is real.

4. Remove the worktree:

   ```bash
   git worktree remove <v1_checkout>
   ```
