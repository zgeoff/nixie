# Taking notes and tidying memory with tasks

Install [Take notes](examples/note-taking/) to ask nixie to save facts from your messages daily.
Install [Tidy memory](examples/memory-consolidation/) to ask nixie to merge, rewrite or retire
memory items weekly. Use the same steps for either example.

nixie schedules both tasks in the last time zone you sent. If you haven't sent one, nixie uses the
deployment default. See the [memory write gate](../architecture/core/memory.md#the-write-gate) to
find out when you need to review a change.

## Install a task

1. Check that `nixie.yaml` sets `format` to a supported version of 4 or later.
2. Copy the example folder into `tasks/` in your definitions source. Keep both files together.
3. To change when the task runs, edit `trigger.schedule`.
4. Update your deployment's definitions directory. In **Definitions**, check that **Take notes** or
   **Tidy memory** appears without `off`. If the task is missing, check the operator log for
   warnings. If `definitions.seeded` reports `refused`, read its error.

See [task definitions](../architecture/core/definitions.md#task-definitions) for how nixie reads and
applies a task.
