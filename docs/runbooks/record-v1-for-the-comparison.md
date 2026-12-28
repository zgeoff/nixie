# Record v1 for the transcript comparison

Record v1 again when you change the script of the
[transcript comparison](../architecture/platform/transcript-comparison.md), or when v1 changes what
it sends the model. The comparison checks v2 against this recording, so an old one hides v1's
change. You need a clean checkout of v1 that you can write to. Run each command from the root of
your v2 checkout.

## Record

1. If you're changing the script, change both drivers:
   `migration/v1-comparison/recorder/v1-recorder.ts` for v1, and
   `migration/v1-comparison/src/test-utils/run-v2-conversation.ts` for v2.
2. Check out v1 in a worktree of its own, and install its dependencies:

   ```bash
   git worktree add --detach <v1_checkout> origin/main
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

5. Run `bun run comparison`. For each difference it reports, follow
   [Run it](../architecture/platform/transcript-comparison.md#run-it) to update the expected
   differences.

   Expect: the comparison passes.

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
