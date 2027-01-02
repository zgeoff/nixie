# Ask about a recording, and talk instead of typing

You can attach a voice memo or a song to a message, and the assistant can ask Google Gemini what it
says or how it sounds. You need a key from Google for that. To talk instead of typing, you need no
key.

## Connect Gemini

nixie sends a recording to Gemini only when the assistant asks about it. Google charges for each
question.

1. Open **Model providers** and look for a Google Gemini account under **Accounts**. You can use the
   account you use for [drawing](connect-services.md#drawing).
2. If you need a key, make one on the [API keys page](https://aistudio.google.com/apikey) of Google
   AI Studio. Set up billing for the key's Google Cloud project. Without billing, Google may use
   your recordings to improve its products, and people at Google may listen to them. See
   [Google's terms](https://aistudio.google.com/docs/terms) for how your country changes this.
3. If the account is missing, press **Connect** and pick **Google Gemini**. Name the account, paste
   the key and press **Connect**. Press **Skip** to leave every use off for now.
4. On **Recordings**, select the account. Turn on the **Recordings for** switch with that account's
   name, and press **Save**. Choosing an account alone gives it no access.
5. Check the model and prices. Changing the model or account clears prices you entered. Leave a
   price blank to use the suggested one. For the estimate on "Spending", nixie rounds the full
   recording length up to whole seconds, multiplies by the price per second and adds the price per
   question.

To stop sending audio, turn off the account's **Recordings for** switch. Other permitted uses keep
working. If nixie uploaded a temporary copy before you turned recordings off, it can still ask
Google to delete that copy while the account stays connected.

The default prices assume 32 input tokens per second of audio and 3,000 per prompt. nixie requests
at most 500 output tokens per answer.

To update the prices, multiply each token count by
[Google's rate](https://aistudio.google.com/docs/pricing) per million tokens and divide by one
million. Enter the audio cost per second and the combined prompt and answer cost per question in
dollars. Press "Save" below the prices.

## Ask about a recording

1. In the conversation, press "+", then "Recording" or "File", and pick one recording. You can send
   one recording per message, up to 20 minutes and 50 MiB.
2. Write what you want to know, such as "What does the caller ask me to bring?", and press "Send".

The assistant can ask again later about a recording that you sent before.

## Talk instead of typing

On a phone, the keyboard's own microphone types what you say, but only on a page that may use the
microphone. nixie keeps no sound of it.

1. Open nixie at its [HTTPS address](connect-services.md#before-you-connect-anything).
2. In the conversation, press "+", then "Turn on voice typing", and allow the microphone. Expect:
   "Voice typing on".
3. Tap the message box, then the microphone on the keyboard.

When you see "Voice typing blocked", press it for the steps that allow the microphone.
