# Move reminders to triggers

A trigger with a note does the job of a reminder. It posts its note in its [thread](threads.md) and,
unless it names one agent, wakes every agent there. Release 0.213.0 has both, and later releases
have no reminders. While a reminder still waits, a later release refuses to start. Move your waiting
reminders on release 0.213.0, then upgrade.

A trigger sends no notice to your phone. For a note that has to reach your phone, have the agent
send you a notice with `notifications_send` when the trigger fires.

1. Start release 0.213.0, with the [Compose](compose.md#upgrade) or
   [Kubernetes](kubernetes.md#upgrade) upgrade steps. If a later release refused to start, start
   release 0.213.0 again.
2. Open **Reminders** and note each reminder that still waits, with its thread and its next time.
   Note which repeats you skipped or put off, and which reminders have to reach your phone.
3. Open **Agents** and check that the agent has the tools `reminders_list`, `reminders_cancel`,
   `triggers_list`, `triggers_set`, `triggers_stop`, `triggers_skip` and `triggers_postpone`. Add
   any that are missing. For a reminder that has to reach your phone, the agent also needs
   `notifications_send`.
4. Send the agent this message, with the reminders that have to reach your phone in place of
   `<reminders for my phone>`. Write "none" if there are none.

   ```text
   Move my reminders to triggers. List the triggers and every page of the reminders. For each
   reminder that still waits, set a trigger on the same thread. For one time, use the reminder's
   exact next time. For a repeat, use the same schedule. Use the reminder's name and note as the
   trigger's note. These reminders have to reach my phone: <reminders for my phone>. In the note of
   each of their triggers, also say to send me a notice with notifications_send. If a repeat's
   timing says "always" before a zone, name that zone in the trigger's schedule. Otherwise leave the
   schedule's zone out, so that it follows me when I travel. Then list the triggers again, and
   compare each trigger's next time with its reminder's. If the trigger comes sooner, skip or put
   off its next time until the two match. Cancel a reminder once its trigger has the same schedule
   and next time. If you can't set a trigger that matches, stop any trigger you set for that
   reminder, leave the reminder as it is, and tell me why. Then find each trigger that waits for a
   quiet conversation and wakes one agent. Set it again on the same thread with no agent, and keep
   its end and its window. Once the new one is set, stop the old one. Tell me each reminder you
   moved and the trigger that replaced it.
   ```

   If you installed nixie before release 0.213.0, nixie can ask you before the agent changes a
   trigger. Check the trigger named on each card, then approve the card.

5. Open **Triggers**. Compare each trigger's thread, note and next time with your notes. Expect: a
   trigger for each reminder you moved, with the same next time.
6. Open **Reminders**. Expect: only the reminders that the agent couldn't move still wait. The agent
   can leave a repeat that you put off. Send the message again once the later time has come. Cancel
   a reminder that you no longer need.
7. Once no reminder waits, upgrade to the newest release.

A trigger that was set before release 0.213.0 can wake one agent alone. Check whom each one wakes in
**Triggers**. To have a trigger wake every agent in its thread, set it again with no agent, then
stop the old one.
