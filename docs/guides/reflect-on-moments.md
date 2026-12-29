# Have nixie reflect on your moments

A moment is a stretch of your conversation that nixie keeps under a title, so that you and nixie can
read its exact words again later. A reflection is a model's own reading of a moment, written after
the conversation has moved on. Set up a task that reflects each night on the moments that have no
reflection yet. The model chooses which moments to read. In the brief, ask the model to read up to 3
moments, oldest first. nixie doesn't enforce that order or limit.

With memory on, the model sees your pinned memory. Along with the 4 tools in the message, nixie
gives the task 2 tools to read memory, `memory_recall` and `memory_list_unused`. The task also has
built-in tools, including ones to check the time and send a message.

1. Send nixie this message in the conversation.

   ```text
   Start a task each day at 04:00, called "Reflect on moments". Leave memory on for this task.
   Give it these tools: moments_find, moments_read, moments_reflect and log_read.
   Give it this brief: List all pages of active moments with moments_find. Skip moments that
   already have a reflection. Take at most 3, oldest first. Read each one whole with moments_read
   and use its thread ID with log_read to read the conversation around it. Then
   write one reflection on each with moments_reflect. Change nothing else about a moment. Report
   what you did.
   ```

   Open "Tasks" to check when the task starts next.

2. The next morning, open "Moments". If the task added a reflection, pick a moment marked "1
   reflection". The reflection shows the model that wrote it and the date.

To change the time or how many moments the model reads, tell nixie in the conversation. To end the
task, press "Stop" beside it on "Tasks". To remove a reflection that you don't want, press "Remove
this reflection" beside it.

Ask the assistant to correct a reflection in place, even if a different model wrote it.
