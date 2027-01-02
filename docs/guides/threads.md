# Work in threads

1. Open **Threads** and choose **New thread**.
2. Pick an agent or leave **Default agent** selected.
3. Write your first message and press **Start thread**. nixie opens the thread.

When you come back, nixie opens the thread you last had open on that device. Reopen any other thread
from **Threads**, or use **Find threads** to search by subject.

You can keep writing in the thread while an approval card waits. Answer the request on the card.
While the agent is writing a reply, press **Interrupt** to stop its turn. If the thread has several
participants, press the button that names the agent, such as **Interrupt Fern**.

## Pause, stop or start a thread fresh

In the thread, open **Options**. Each button acts on every agent in that thread and on no other
thread.

- To hold the agents' turns, press **Pause**. To let them go on, press **Resume**.
- To end the running turns and hold the thread, press **Stop**, then **Stop the conversation**. The
  thread reads **Paused** until you press **Resume**.
- While a thread is paused or stopped, a queued send that has not started waits until you press
  **Resume**. A send that has started can still finish.
- To cancel a queued send or a timer, open **Queued sends and timers** and cancel it there.
- To have each agent skip the earlier messages from its next turn, press **Start fresh**. Every
  message stays on the page.

When an agent fails to answer, press **Retry** above the box where you write. In a thread with
several agents, each agent that failed has its own **Retry**.

## Add or remove an agent

1. Open **Options**, press **Add agent** and choose the agent you want to bring in.
2. To share earlier posts, open **Share earlier messages** and select the posts you want to share.
3. Confirm with the button that names the agent, such as **Add Fern**. The agent joins the thread
   and can receive future posts.

If only one agent remains, add another agent before removing it. In **Options**, press the button
beside the agent you want to remove, such as **Remove Fern**. Check the pending actions and confirm
the removal.

If nixie asks you to review the participants, check who is in the thread. To try again, press
**Send** on the refused message in the conversation list.

## Use a model in one thread

If the model you want is missing, [add a named model](models.md#choose-what-runs-on-it) on
**Models**. Choose a model when you start a thread. In a thread with one agent, open **Options**,
then **Change model**. With several agents, open the control by name, such as **Change model for
Fern**. Pick a model and press **Use this model**. Read how nixie handles a
[model change during a turn](../architecture/assistant/models.md#work-in-progress).

## Set a heartbeat

A heartbeat gives each agent in a thread a turn of its own once it has been idle for a set time. In
the thread, open **Options**. Under **Heartbeat**, enter the number of minutes and press **Save**.
To turn it off, clear the field and press **Save**. You can also ask an agent to set it.

An agent that has had no turn in the thread gets no heartbeat until it has had one.

## Change how often agents wake each other

In **Tinker**, open **Thread settings**. Under **Messages between agents**, enter how many times
agents can wake each other in a row and press **Save**. Enter 0 for no limit. At the limit, nixie
saves the message without waking an agent.

## Schedule a thread

Ask an agent to schedule a new thread with an opening message and a time. Open **Scheduled threads**
from **Threads**. To change the message or time, press **Edit schedule**, make the change and press
**Save changes**. To stop future openings, press **Cancel schedule**. To change the agent, cancel
the schedule and ask for another.

## Inspect a model request

1. In a thread, open **Options** and press the **Show what the model was sent** button.
2. Press **Inspect model input** on the reply you want. To inspect a turn that ended without one,
   pick the turn under **Turn without a final reply**.
3. Use **Request** to select another request from the same turn.

Under **Saved**, read the stored request body. Under **Reconstructed**, read what nixie recovered
and check the listed gaps. If you see **Unavailable**, nixie cannot show that request.

To save bodies for future requests, turn on copying on **Models** if your installation shows the
[copying controls](../architecture/assistant/request-copies.md#which-requests-leave-a-copy).
