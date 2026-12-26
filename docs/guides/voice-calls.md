# Talk with the assistant on a call

You can talk with the assistant out loud from a browser, and it can ring you. The speech service is
Grok Voice, from xAI. During a call, your voice, the persona and what the tools give back go to that
service. xAI charges for each minute.

## Connect the speech service

1. Sign up at the [xAI console](https://console.x.ai), and add credit.
2. Make a key on its [API keys page](https://console.x.ai/team/default/api-keys).
3. On nixie's "Calls" page, paste it in "Key" and press "Save the key".
4. Under "Settings", choose a voice. Fill in "Dollars a minute" from
   [xAI's prices](https://docs.x.ai/developers/pricing) for the model that the page names, then
   press "Save".

   Without a price, the "Spending" page shows the cost of a call as unknown. When you change the
   model, fill in the price again.

## Make a call

1. Press "Start a call", and let the browser use the microphone. Expect: "Connected".
2. Talk. You can move to any other page of nixie during the call.

When the call ends, the conversation gets a summary of it. You can read every word on the "Calls"
page, and nixie keeps no sound.

## Let the assistant ring you

A ring reaches you as a notice, also while nixie is open, so [turn on notices](notices.md) in the
browser you want it on. Press the notice to answer. Under "Settings", choose how long a ring waits,
how many rings an hour you allow, and whether nixie may ring in quiet hours.

To stop every ring for a while, tick "Do not disturb". To try a ring, ask for one, such as "Ring me
now, to test it."

To change how the assistant talks on a call, edit "call" on the "Instructions" page.
