# Ask about a recording, and talk instead of typing

You can attach a voice memo or a song to a message, and the assistant can ask Google Gemini what it
says or how it sounds. You need a key from Google for that. To talk instead of typing, you need no
key.

## Connect Gemini

nixie sends a recording to Gemini only when the assistant asks about it. Google charges for each
question.

1. Open the [API keys page](https://aistudio.google.com/apikey) of Google AI Studio, and make a key.
2. Set up billing for the key's Google Cloud project. Without billing, Google may use your
   recordings to improve its products, and people at Google may listen to them. See
   [Google's terms](https://aistudio.google.com/docs/terms) for how your country changes this.
3. On nixie's "Recordings" page, paste the key in "Key" and press the "Save" beside it. Expect:
   "nixie has the key." nixie tries the key with the first question, so a wrong key shows only then.
4. Leave the model and its prices as they are, unless you want another model. The prices match what
   Google charges for `gemini-3.8-flash` from January 2027. nixie works out the cost of each
   question from them, and shows it on the "Spending" page.

For another model, or when Google changes its prices, work out the two prices from
[Google's list](https://aistudio.google.com/docs/pricing). Google prices a million tokens at a time,
so use these counts:

- A second of a recording is 32 tokens in.
- A question is up to 3,000 tokens in and 500 tokens out.

## Ask about a recording

1. In the conversation, press "Recording" and pick a file. You can attach one recording to a
   message, of up to 20 minutes and 50 MB.
2. Write what you want to know, such as "What does the caller ask me to bring?", and press "Send".

The assistant can ask again later about a recording that you sent before.

## Talk instead of typing

On a phone, the keyboard's own microphone types what you say, but only on a page that may use the
microphone. nixie keeps no sound of it.

1. Open nixie at its [HTTPS address](connect-services.md#before-you-connect-anything).
2. In the conversation, press "Turn on voice typing", and allow the microphone. Expect: "Voice
   typing on".
3. Tap the message box, then the microphone on the keyboard.

When you see "Voice typing blocked", press it for the steps that allow the microphone.
