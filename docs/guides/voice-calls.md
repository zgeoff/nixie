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

1. Sign up at the [xAI console](https://console.x.ai), and add credit.
2. Make a key on its [API keys page](https://console.x.ai/team/default/api-keys).
3. In Tinker, open "Call settings" and paste the key under "Grok Voice".
4. Press "Save the key".
5. Under "Settings", choose a voice.
6. In "Dollars a minute", give the price of the model that the page names, from
   [xAI's prices](https://docs.x.ai/developers/pricing).
7. Press "Save".

   Without a price, the "Spending" page shows the cost of a call as unknown. When you change the
   model, fill in the price again.

## Make a call

1. Open the thread that you want to talk about, and press "Call", the phone button at the top. When
   several agents are in the thread, pick one by name. Allow microphone access and wait for
   "Connected".
2. Talk. Press "Show the words" to read along. If a line ends early, press "Read full line".
3. You can move to another page during the call. Press "Back to the call" to return to its thread.

The call opens with the recent chat of its thread, and you talk to the thread's agent, or to the one
that you picked. What you ask for on the call, such as a trigger or a file, stays with that thread.

When the call ends, the thread gets a report of it, with a summary when the model writes one. To
read the words, press "Transcript" on the report. Press "Show more" for later lines when the call
spans more than one page. nixie keeps no sound.

To erase one line, press "Forget" beside it, then "Forget for good". If the report repeats those
words, forget the report in the thread too.

If the assistant keeps interrupting, open "Call diagnostics" during the call. Press "Mark
interruption" each time it happens. Press "Save call log" to download timings and volume levels
without speech or transcripts.

## Let the assistant ring you

A ring reaches you as a notice, also while nixie is open, so [turn on notices](notices.md) in the
browser you want it on. Press the notice to open the thread of the agent that rang you, and press
"Answer". Under "Settings", choose how long a ring waits. Then press "Save".

You can still receive rings during [quiet hours](notices.md#set-quiet-hours). To stop every ring for
a while, tick "Do not disturb" in "Call settings". To try a ring, ask for one, such as "Ring me now,
to test it."

To change how the assistant talks on a call, edit "Calls" on the "Instructions" page.
