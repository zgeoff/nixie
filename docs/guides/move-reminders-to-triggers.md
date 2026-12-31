# Move reminders to triggers

A trigger with a note does the job of a reminder. Send one message to have an agent move the
reminders that still wait.

A trigger posts its note in the thread and wakes the agents there. It sends no notice to your phone,
so keep a reminder that has to reach your phone.

1. Open **Reminders** and note each reminder that still waits, with its thread and its next time.
   Note which repeats you skipped or put off.
2. Send this message to an agent. The agent needs the tools `reminders_list`, `reminders_cancel`,
   `triggers_list`, `triggers_set`, `triggers_stop`, `triggers_skip` and `triggers_postpone`. If it
   has `reminders_set` and no `triggers_set`, add the trigger tools to the agent on **Agents**
   first. On an installation that started before this release, nixie can ask you before an agent
   stops a trigger. Approve those cards.

   ```text
   Move my reminders to triggers. List the reminders and the triggers. For each reminder that still
   waits, set a trigger with the same time or schedule, on the same thread, with the reminder's name
   and note as the trigger's note. If a repeat's timing says "always" before a zone, name that zone
   in the trigger's schedule. Otherwise leave the schedule's zone out, so that it follows me when I
   travel. Once a trigger is set, cancel its reminder. If a repeat's next
   time was skipped or put off, skip or put off the trigger's next time in the same way. Then set
   each trigger that waits for a quiet conversation again, on the same thread, and stop the old one.
   Tell me each reminder you moved, the trigger that replaced it, and anything you couldn't move.
   ```

3. Open **Triggers**. Compare each trigger with your notes: its thread, its note and its next time.
   Expect: a trigger for each reminder that waited, with the same next time.
4. Open **Reminders**. Expect: no reminder waits, apart from the ones you chose to keep.

A trigger that was set before this release wakes only the agent that set it. Set it again to have it
wake every agent in its thread.
