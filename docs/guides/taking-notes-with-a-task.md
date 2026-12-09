# Taking notes and tidying memory with tasks

Install [Take notes](examples/note-taking/) to save facts from your messages each day. Install
[Tidy memory](examples/memory-consolidation/) to merge, rewrite or retire memory items each week.
Use the same steps for either example.

Both schedules use your time zone. See the
[memory write gate](../architecture/core/memory.md#the-write-gate) for when you review a change.

## Install a task

1. Check that `nixie.yaml` in your definitions repo sets `format` to a supported version of 4 or
   later.
2. Copy the example folder into `tasks/` in your definitions repo. Keep both files together.
3. To change when the task starts, edit `trigger.schedule` in the task declaration.
4. Merge the change so it reaches the definitions checkout your deployment reads. Look for
   `definitions.seeded` with `status` set to `seeded` in the operator log. If the status is
   `refused`, check the logged error.

See [task definitions](../architecture/core/definitions.md#task-definitions) for how nixie reads and
applies a task.
