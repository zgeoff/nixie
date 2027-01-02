# Work in threads

1. Open **Threads** and choose **New thread**.
2. Pick an agent or keep the default. When nixie knows the default agent's name, look for
   **(default)** beside it.
3. Write your first message and press **Start thread**. nixie opens the thread.

If you visit another page in nixie before sending, return to **New thread** in the same tab. Your
draft keeps the agent and model you chose. If either is unavailable, pick another before you send.

Reopen a thread from **Threads**, or use **Find threads** to search by title.

You can keep writing in the thread while an approval card waits. Answer the request on the card.
While the agent is writing a reply, press **Interrupt** to stop its turn. If the thread has several
participants, press the button that names the agent, such as **Interrupt Fern**.

## Pause, stop or start a thread fresh

In the thread, open **Options**. Each button acts on every agent in that thread and on no other
thread.

- To hold the agents' turns, press **Pause thread**. To let them go on, press **Resume thread**.
- To end the running turns and hold the thread, press **Stop now**, then **Stop thread**. The thread
  reads **Paused** until you press **Resume thread**.
- While a thread is paused or stopped, a queued send that has not started waits until you press
  **Resume thread**. A send that has started can still finish.
- To cancel a queued send or a timer, open **Options** and press **Cancel** beside it.
- To have each agent skip the earlier messages from its next turn, press **Start fresh**. Every
  message stays on the page.

When an agent fails to answer, press **Retry** above the box where you write. In a thread with
several agents, each agent that failed has its own **Retry**.

## Rename a thread

Open the thread and press the pencil beside its title. Enter up to 120 characters on one line and
press **Save**. All your devices show the new title.

## Add or remove an agent

1. Open the participants at the top of the thread. Press **Add agent** and choose the agent you want
   to bring in.
2. To share earlier posts, open **Share earlier messages** and select the posts you want to share.
3. Confirm with the button that names the agent, such as **Add Fern**. The agent joins the thread
   and can receive future posts.

If only one agent remains, add another agent before removing it. Among the participants, press
**Remove** beside the agent you want to remove. Check the pending actions and confirm the removal.

If nixie asks you to review the participants, check who is in the thread. To try again, press
**Send** on the refused message in the conversation list.

## Use a model in one thread

If the model you want is missing, [add a named model](models.md#choose-what-runs-on-it) on
**Models**. Choose a model when you start a thread. Open the participants at the top of the thread
and choose a model beside the agent’s name. The change takes effect when you choose it. Read how
nixie handles a [model change during a turn](../architecture/assistant/models.md#work-in-progress).

## Set a heartbeat

A heartbeat gives each agent in a thread a turn of its own once it has been idle for a set time. In
the thread, open **Options**. Under **Heartbeat**, enter the number of minutes and press **Save**.
To turn it off, clear the field and press **Save**. You can also ask an agent to set it.

An agent that has had no turn in the thread gets no heartbeat until it has had one.

## Change how often agents wake each other

In **Tinker**, open **General**. Under **Messages between agents**, enter how many times agents can
wake each other in a row and press **Save**. Enter 0 for no limit. At the limit, nixie saves the
message without waking an agent.

## Schedule a thread

Ask an agent to schedule a new thread with an opening message and a time. Open **Scheduled threads**
from **Threads**. Open the schedule’s menu. To change the message, the time, how often the thread
repeats or its weekdays, press **Edit schedule**, make the change and press **Save changes**. To
stop future openings, press **Cancel schedule** and confirm. To change the agent, cancel the
schedule and ask for another.

## Inspect a model request

1. In a thread, open **Options** and press **Model input**.
2. Press **Inspect model input** on the reply you want. To inspect a turn that ended without one,
   pick the turn under **Turn without a final reply**.
3. Use **Request** to select another request from the same turn.

Under **Saved**, read the stored request body. Under **Reconstructed**, read what nixie recovered
and check the listed gaps. If you see **Unavailable**, nixie cannot show that request.

To save bodies for future requests, turn on copying on **Models** if your installation shows the
[copying controls](../architecture/assistant/request-copies.md#which-requests-leave-a-copy).
