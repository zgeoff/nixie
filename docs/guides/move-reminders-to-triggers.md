# Move reminders to triggers

A trigger with a note does the job of a reminder. It posts its note in its [thread](threads.md) and
wakes the agents there. Release 0.213.0 has both, and later releases have no reminders. While a
reminder still waits, a later release refuses to start. Move your waiting reminders on release
0.213.0, then upgrade.

A trigger sends no notice to your phone. For a note that has to reach your phone, have the agent
send you a notice with `notifications_send` when the trigger fires.

1. Start release 0.213.0, with the [Compose](compose.md#upgrade) or
   [Kubernetes](kubernetes.md#upgrade) upgrade steps. If a later release refused to start, start
   release 0.213.0 again.
2. Open **Reminders** and note each reminder that still waits, with its thread and its next time.
   Note which repeats you skipped or put off, and which reminders have to reach your phone.
3. Open **Agents** and check that the agent has the tools `reminders_list`, `reminders_cancel`,
   `triggers_list`, `triggers_set`, `triggers_stop`, `triggers_skip` and `triggers_postpone`. Add
   any that are missing.
4. Send the agent this message, with the reminders that have to reach your phone in place of
   `<reminders for my phone>`. Write "none" if there are none.

   ```text
   Move my reminders to triggers. List the reminders and the triggers. For each reminder that still
   waits, set a trigger with the same time or schedule, on the same thread, with the reminder's name
   and note as the trigger's note. These reminders have to reach my phone: <reminders for my phone>.
   In the note of each of their triggers, also say to send me a notice with notifications_send. If a
   repeat's timing says "always" before a zone, name that zone in the trigger's schedule. Otherwise
   leave the schedule's zone out, so that it follows me when I travel. If a repeat's next time was
   skipped or put off, compare the next time of its trigger with that of the reminder. A new trigger
   may already start at the same time, so skip or put off its next time only until the two match.
   Once a trigger is set, cancel its reminder. Then set each trigger that waits for a quiet conversation again, on the
   same thread, and stop the old one. Tell me each reminder you moved, the trigger that replaced it,
   and anything you couldn't move.
   ```

   If you installed nixie before release 0.213.0, nixie can ask you before the agent stops a
   trigger. Approve those cards.

5. Open **Triggers**. Compare each trigger's thread, note and next time with your notes. Expect: a
   trigger for each reminder you moved, with the same next time.
6. Open **Reminders**. Expect: no reminder still waits.
7. Upgrade to the newest release.

A trigger that was set before release 0.213.0 wakes only the agent that set it. Set it again to have
it wake every agent in its thread.
