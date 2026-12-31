# Move reminders to triggers

A trigger with a note does the job of a reminder. It posts its note in its [thread](threads.md) and
wakes the agents there. Send one message to have an agent move your waiting reminders.

A trigger sends no notice to your phone. Choose the reminders that have to reach your phone, and
name them in the message so that the agent leaves them alone.

1. Open **Reminders** and note each reminder that still waits, with its thread and its next time.
   Note which repeats you skipped or put off, and which reminders you want to keep.
2. Open **Agents** and check that the agent has the tools `reminders_list`, `reminders_cancel`,
   `triggers_list`, `triggers_set`, `triggers_stop`, `triggers_skip` and `triggers_postpone`. Add
   any that are missing.
3. Send the agent this message, with the reminders you want to keep in place of
   `<reminders to keep>`. Write "none" to move them all.

   ```text
   Move my reminders to triggers. Leave these reminders as they are: <reminders to keep>. List the
   reminders and the triggers. For each other reminder that still waits, set a trigger with the same
   time or schedule, on the same thread, with the reminder's name and note as the trigger's note. If
   a repeat's timing says "always" before a zone, name that zone in the trigger's schedule.
   Otherwise leave the schedule's zone out, so that it follows me when I travel. Then compare the
   next time of the trigger with the next time of the reminder. If the trigger comes sooner, skip or
   put off its next time until the two match. If the reminder comes sooner, also set a trigger for
   that one time, with the same note. Cancel a reminder only when a trigger comes at its next time.
   When you have moved the reminders, set each trigger that waits for a quiet conversation again, on
   the same thread, and stop the old one. Tell me each reminder you moved, the trigger that replaced
   it, and anything you couldn't move.
   ```

   If you installed nixie before this release, nixie can ask you before the agent stops a trigger.
   Approve those cards.

4. Open **Triggers**. Compare each trigger's thread, note and next time with your notes. Expect: a
   trigger for each reminder you moved, with the same next time.
5. Open **Reminders**. Expect: only the reminders you chose to keep still wait.

A trigger that was set before this release wakes only the agent that set it. Set it again to have it
wake every agent in its thread.
