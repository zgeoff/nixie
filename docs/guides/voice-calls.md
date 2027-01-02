# Talk with the assistant on a call

You can talk with the assistant out loud from a browser, and it can ring you. The speech service is
Grok Voice, from xAI. During a call, your voice, the agent's persona and instructions, and what the
tools give back go to that service. Each time the speech connection opens, including on a reconnect,
nixie sends recent chat. xAI charges for each minute.

For an agent with memory on, nixie also sends xAI the memory index each time the call connects or
reconnects. The index holds a short line for each of that agent's memories and each system memory,
grouped by topic. When a topic is long or space runs short, nixie leaves out some lines. A memory
with no short line of its own shows the start of its text instead. The line for a short memory can
hold the whole text.

## Connect the speech service

If you have an xAI account in nixie, open **Call settings** and start at step 5.

1. Sign up at the [xAI console](https://console.x.ai), and add credit.
2. Make a key on its [API keys page](https://console.x.ai/team/default/api-keys).
3. In Tinker, open **Model providers**. Press **Connect** and pick **xAI**. Name the account, paste
   the key and press **Connect**.
4. Tick **Allow live speech**, choose a **Live speech model** and press **Save**.
5. On **Call settings**, select the account and choose a voice. If the account's **Live speech for**
   switch is off, turn it on.
6. In **Dollars a minute**, enter the rate for that model from
   [xAI's prices](https://docs.x.ai/developers/pricing). Press **Save**.

Without a price, the "Spending" page shows the cost of a call as unknown. Changing the model or
account clears the rate for the next call. To end an active call and prevent further calls on the
account, turn off its **Live speech for** switch.

To get written summaries, turn on **Call summaries** on the
[conversation account](models.md#change-what-an-account-can-do). This lets nixie send it the
transcript. You can leave summaries off and still make calls.

To change the key or disconnect the account,
[open it in Model providers](models.md#replace-a-key-or-switch-accounts).

## Make a call

1. Open the thread that you want to talk about, and press "Call", the phone button at the top. When
   several agents are in the thread, pick one by name. Allow microphone access and wait for
   "Connected".
2. Talk. Press "Transcript" to read along. If a line ends early, press "Read full line". You can
   move to any other page of nixie during the call.

The call opens with the recent chat of its thread, and you talk to the thread's agent, or to the one
that you picked. What you ask for on the call, such as a trigger or a file, stays with that thread.

When the call ends, the thread gets a report even without a summary. Press **Transcript** on the
report to read the words or check why a summary is missing. nixie keeps no sound.

To erase a line, open "Line actions" beside it. Press "Forget", then "Forget for good". If the
report repeats those words, forget the report in the thread too.

## Let the assistant ring you

A ring reaches you as a notice, also while nixie is open, so [turn on notices](notices.md) in the
browser you want it on. Press the notice to open the thread of the agent that rang you, and press
"Answer". Under "Settings" on "Call settings", choose how long a ring waits. Then press "Save".

You can still receive rings during [quiet hours](notices.md#set-quiet-hours). To silence incoming
calls on all devices, open "Session controls" and turn on "Do not disturb". You can also change this
in "General" or "Call settings" in Tinker.

To change how the assistant talks on a call, edit "Calls" on the "Instructions" page.
