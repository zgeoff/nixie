# Talk with the assistant on a call

You can talk with the assistant out loud from a browser, and it can ring you. The speech service is
Grok Voice, from xAI. During a call, your voice, the agent's persona and instructions, and what the
tools give back go to that service. Each time the speech connection opens, including on a reconnect,
nixie sends recent chat. xAI charges for each minute.

For an agent with shared memory, nixie also sends xAI the memory index each time the call connects
or reconnects. The index holds a short line for each memory, grouped by topic. When space runs
short, some lines are left out or folded away. A memory with no short line of its own shows the
start of its text instead. For a short memory, its line can hold the whole text. Text that the index
leaves out goes to xAI only when the assistant looks it up on the call.

## Connect the speech service

1. Sign up at the [xAI console](https://console.x.ai), and add credit.
2. Make a key on its [API keys page](https://console.x.ai/team/default/api-keys).
3. On nixie's "Calls" page, paste the key in the field under "Grok Voice".
4. Press "Save the key".
5. Under "Settings", choose a voice.
6. In "Dollars a minute", give the price of the model that the page names, from
   [xAI's prices](https://docs.x.ai/developers/pricing).
7. Press "Save".

   Without a price, the "Spending" page shows the cost of a call as unknown. When you change the
   model, fill in the price again.

## Make a call

1. Press "Start a call", and let the browser use the microphone. Expect: "Connected".
2. Talk. You can move to any other page of nixie during the call.

When you start a call, you talk to your default agent. When you answer a ring, you talk to the agent
that rang you.

When the call ends, the conversation gets a report of it, with a summary when the model writes one.
To read every word, press "Show the words" on the "Calls" page before you load the page again or
start another call. nixie keeps no sound.

## Let the assistant ring you

A ring reaches you as a notice, also while nixie is open, so [turn on notices](notices.md) in the
browser you want it on. Press the notice to answer. Under "Settings", choose how long a ring waits.
Then press "Save".

You can still receive rings during [quiet hours](notices.md#set-quiet-hours). To stop every ring for
a while, tick "Do not disturb". To try a ring, ask for one, such as "Ring me now, to test it."

To change how the assistant talks on a call, edit "Calls" on the "Instructions" page.
