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
   triggers and every page of the reminders. For each other reminder that still waits, set a trigger
   on the same thread. For one time, use the reminder's exact next time. For a repeat, use the same
   schedule. Use the reminder's name and note as the trigger's note. If a repeat's timing says
   "always" before a zone, name that zone in the trigger's schedule. Otherwise leave the schedule's
   zone out, so that it follows me when I travel. Then list the triggers again, and compare each
   trigger's next time with its reminder's. If the trigger comes sooner, skip or put off its next
   time until the two match. Cancel a reminder once its trigger has the same schedule and next time.
   If you can't set a trigger that matches, stop any trigger you set for that reminder, leave the
   reminder as it is, and tell me why. Then find each trigger that waits for a quiet conversation
   and wakes one agent. Set it again on the same thread with no agent, and keep its end and its
   window. Once the new one is set, stop the old one. Tell me each reminder you moved and the
   trigger that replaced it.
   ```

   If you installed nixie before release 0.213.0, nixie can ask you before the agent changes a
   trigger. Check the trigger named on each card, then approve the card.

4. Open **Triggers**. Compare each trigger's thread, note and next time with your notes. Expect: a
   trigger for each reminder you moved, with the same next time.
5. Open **Reminders**. Expect: only the reminders you chose to keep, and any that the agent couldn't
   move, still wait. The agent can leave a repeat that you put off. Send the message again once the
   later time has come.

A trigger that was set before release 0.213.0 can wake one agent alone. Check whom each one wakes in
**Triggers**. To have a trigger wake every agent in its thread, set it again with no agent, then
stop the old one.
