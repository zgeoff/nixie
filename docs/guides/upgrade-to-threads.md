# Upgrade from tasks to threads

If your installation has a **Tasks** page, start release 0.211.0 on it once before you move to a
later release. Release 0.212.0 can still turn tasks into threads, but 0.212.1 and later releases
can't. If a store still holds tasks, those releases open it but don't show the tasks.

Finish or cancel pending approvals and running scripts on the release you have before you upgrade.
The upgrade removes task calls from the client API and agent tools. Prepare replacements in your
clients and scripts before switching releases. After the upgrade, open former task conversations in
**Threads** and coding sessions in **Coding**. Find future starts under reminders, scheduled threads
or triggers.

**Back up before you switch releases.** nixie takes no copy of the store before an upgrade. Once the
new release has upgraded the store, you can go back to the release you have only by restoring your
backup.

## Prepare the old release

1. Stop submitting new work from clients and scripts. Resolve pending approvals and let approved
   work finish on the old release. To stop a running script from your client, call `scripts.stop`
   with its `scriptID`.
2. If you cannot tell whether a send happened, keep it held while you check its destination. Follow
   [sends and lost replies](../architecture/policy/sends.md).
3. On the old release, open **Tasks** in each browser with unsent task messages. Send the drafts you
   still want to submit and settle any resulting approvals or scripts on that release. For drafts
   you want to post later, save their text and attachments separately before selecting **Discard**
   on the unsent messages.
4. Wait until each task you care about has finished what it is doing. The upgrade wakes no agent, so
   a task that is still working, or that has a message it has not read, stops there.
5. Write down which tasks, reminders and triggers you expect to keep. Include the next times and
   destinations. Once you settle the pending work, select **Pause nixie**. Keep the settings of the
   release you have.
6. [Back up before the upgrade](../runbooks/backup-and-restore.md#back-up-before-an-upgrade) with
   the release you have. Expect: `backed up <data_path> into <backup_folder>`. Write down the
   snapshot ID that restic prints, because a rollback needs it. Don't switch releases until you have
   that backup.

## Switch releases and check the result

1. Upgrade the existing installation to 0.211.0 using the
   [Compose upgrade steps](compose.md#upgrade) or the
   [Kubernetes upgrade steps](kubernetes.md#upgrade). Skip their backup step, because you have just
   made that backup. Nixie prepares history and future starts before it dispatches work.
2. If startup asks you to settle work or repair records on the previous release, follow
   [the rollback steps](../runbooks/backup-and-restore.md#go-back-after-an-upgrade). Settle the
   remaining work there. Pause nixie and take a fresh backup before retrying.
3. While nixie is paused, open **Threads** and check the history and authors. In **Reminders**,
   check the destination thread and next time. Open **Scheduled threads** from **Threads** to check
   the agent and next opening time. Use `threads.list-waits` to check where event triggers deliver.
   If you customized instructions, [check your saved prompt edits](#review-saved-prompt-edits).
4. Select **Resume nixie** when those checks pass. If you need to go back, follow
   [the rollback steps](../runbooks/backup-and-restore.md#go-back-after-an-upgrade) before resuming.
   A restored backup starts with work held. Before resuming sends after a restore, check recorded
   outcomes. Restoring an older backup can repeat a send.

## Find a former task or its next start

| What the task did                                                          | Where to look after upgrading                                                                                          |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Worked in a thread without a future start                                  | Open its history from **Threads**. Send a message there to continue the work.                                          |
| Started at a time and reused a thread                                      | Find a reminder that brings the note back to that thread.                                                              |
| Opened a fresh thread at a time                                            | Find a scheduled thread. Each opening starts with its own first message, even if the previous thread is still working. |
| Waited for an event in an existing thread                                  | Find the trigger in its ordinary thread.                                                                               |
| Opened a fresh thread for an event, such as mail, a text or a quiet period | Find the one ordinary thread created for that task during upgrade. The trigger delivers each later event there.        |

To continue work that stopped at the upgrade, send a message in its thread.

Check the next time against your old settings. Existing reminders keep their destinations. Nixie
uses the same calendar and time-zone rules. A start stays inactive if nixie cannot recover what it
needs to replace it, such as the thread for a reminder or the agent for a scheduled opening. If you
cannot find an expected start, look for its held entry in `threads.list-waits`. Read its
`heldReason` and check the old settings you recorded before setting it up again.

Open earlier task conversations, their files and recorded failures from **Threads**. Settled actions
keep their original keys, recorded rules and spending limits. Forgotten material stays forgotten.

For future work, the agent uses its normal tools and accounts. General rules and the wake limit you
set still apply. Rules scoped to a task stay in the records for earlier work. If you set
`NIXIE_MODEL_CALLS_PER_TURN`, remove it from your settings. The wake limit counts how many times
agents wake one another in a row.

Check the model on converted threads that used a named choice. Nixie keeps the choice when the model
catalog still offers it to the agent. If the choice is gone, the agent uses its ordinary model.

## Review saved prompt edits

Open **Instructions** and select the original agent. Its persona and saved versions carry over. The
agent uses that persona in converted threads, including threads from tasks that skipped it. Each
agent uses its own instructions alongside the shared guidance.

Read earlier conversation and task prompt edits under **The conversation** and **Tasks**. To reuse
wording from an old layout, safety, output, placement or task edit, copy it into the shared guidance
or the relevant agent's instructions. Choose the thread in the editor and preview the full prompt
before saving.

Check any call and summary prompts you edited. You can still read unused edits in their prompt
history. Past requests keep their original prompt references. If a turn resumes from a saved
opening, nixie uses the recorded prompt and tool definitions under the existing authority checks.

## Update clients and scripts

Install the matching version of `@heynixie/contract` for your client. Resolve a destination with
`conversation.list` or `conversation.find`, then use the returned thread ID. For a client message,
read the thread with `conversation.read-thread` and pass the `membershipVersion` you saw when
composing the message to `conversation.send`. If the membership has changed, check the recipients
before submitting again.

| What you want to do                     | Client operation                                                                            | Agent tool                                                                   | Script function                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Open a thread now                       | `conversation.create-thread`                                                                | `threads_create`                                                             | `nixie.threads.create`                                                                      |
| Post in an existing thread              | `conversation.send`                                                                         | `threads_send`                                                               | `nixie.threads.send`                                                                        |
| List or find threads                    | `conversation.list`, `conversation.find`                                                    | `threads_list`, `threads_find`                                               | `nixie.threads.list`, `nixie.threads.find`                                                  |
| Read earlier messages                   | `conversation.read-thread`                                                                  | `threads_read`                                                               | `nixie.threads.read`                                                                        |
| Open a fresh thread at a time           | `conversation.schedule`                                                                     | `threads_schedule`                                                           | `nixie.threads.schedule`                                                                    |
| List, edit or cancel scheduled openings | `conversation.list-schedules`, `conversation.edit-schedule`, `conversation.cancel-schedule` | `threads_list_schedules`, `threads_edit_schedule`, `threads_cancel_schedule` | `nixie.threads.listSchedules`, `nixie.threads.editSchedule`, `nixie.threads.cancelSchedule` |
| Send a note to a thread at a time       | `reminders.set`                                                                             | `reminders_set`                                                              | `nixie.reminders.set`                                                                       |
| List, edit or cancel reminders          | `reminders.list`, `reminders.edit`, `reminders.cancel`                                      | `reminders_list`, `reminders_edit`, `reminders_cancel`                       | `nixie.reminders.list`, `nixie.reminders.edit`, `nixie.reminders.cancel`                    |
| Set, list or stop event triggers        | `threads.wait`, `threads.list-waits`, `threads.stop-wait`                                   | `triggers_set`, `triggers_list`, `triggers_stop`                             | `nixie.triggers.set`, `nixie.triggers.list`, `nixie.triggers.stop`                          |
| Read or set the wake limit              | `conversation.read-wake-limit`, `conversation.set-wake-limit`                               | `threads_read_wake_limit`, `threads_set_wake_limit`                          | `nixie.threads.readWakeLimit`, `nixie.threads.setWakeLimit`                                 |

Use `message` for the words in a thread opening or post. Give a scheduled opening `message` and
`when`, and optionally `agentID`. Give a reminder `name`, `note`, `when` and the existing
`threadID`. When due, the reminder posts once to that thread and reaches all current participants.
Use `agents.choose-default({ agentID })` to change the default agent for future threads.

Replace `tasks.post`, `tasks.message`, `tasks.send`, `tasks_message` and `nixie.tasks.message` with
the post call for your client, agent or script. Check the receipt to see whether the post woke
anyone. To send results to another thread, post them there. Remove any script logic that waits for
task completion or for an automatic report.

To replace `tasks.create`, `tasks_create` or `nixie.tasks.create`, use a thread opening, a scheduled
opening or a reminder. To change or stop a future start, look up the reminder, schedule or trigger
ID. Edit or cancel a reminder or schedule by that ID. If you need a different event, stop the
trigger and set it again. Schedule edits and cancellations affect future openings.

Replace `tasks.list`, `tasks.read` and `tasks.runs` with the list and history calls above. Use
`kernel.questions` to read approval cards, and `kernel.activity` to read settled activity in place
of `tasks.notices`.

Replace `tasks.forget` with `conversation.forget` for a message, and pass the `messageID` that
`conversation.read-thread` returns. To forget the record and result of a tool call in any thread,
call `kernel.forget` with the subject `{ type: 'kernel.action', id: actionID }`.

Replace `models.list-for-tasks` with `models.list`, `models_list_for_tasks` with `models_list`, and
`nixie.models.listForTasks` with `nixie.models.list`. Set `agentModels` in `models.choose` for named
options agents can pick. To choose a model for an agent in one thread, use
`conversation.change-model`. To change your own model as an agent, call `threads_change_model` or
`nixie.threads.changeModel`.
