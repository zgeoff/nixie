# Set up voice calls

Choose GPT-Live for direct browser audio or Grok Voice for calls through your server. With Grok
Voice the speech model answers directly and can ask nixie to use tools. For the two paths, read
[how calls work](../architecture/channels/calls.md).

## Before you start

- Get an API key for the provider you choose. Check its retention terms before calling.
- Your provider receives live microphone audio. With Grok Voice it also receives the persona, tool
  descriptions, call briefs and tool results, including any text history it requests.
- A checkout of your definitions repo whose `nixie.yaml` holds `format: 5`.

## Add the key

nixie holds the key in the secrets file and never sends it to a device or to the model. The key
reaches the provider only from the host.

1. Open your sops secrets file for editing.
2. Add an entry under `connector_credentials`:

   ```yaml
   connector_credentials:
     speech: <speech_api_key>
   ```

   `<speech_api_key>` is the key for the provider you chose.

## Turn on GPT-Live

1. Add the `voice` section to your deployment config:

   ```yaml
   voice:
     provider: gpt-live
     credential: deployment:speech
   ```

2. Add `voice/voice.yaml` to your definitions repo, with the price of a minute in dollars:

   ```yaml
   price_per_minute: 0.05
   ```

   nixie has no default price, and a call refuses to start until you set one. Take the figure from
   OpenAI's [GPT-Live model page](https://developers.openai.com/api/docs/models/gpt-live-1).

3. Merge the definitions change. Then restart nixie, which reads the deployment config and the
   secrets file only at start.

Expect: `calls.start` no longer answers `SPEECH_UNAVAILABLE`. When the secrets file has no `speech`
entry, nixie starts anyway, logs `calls.speech_credential_missing`, and keeps answering
`SPEECH_UNAVAILABLE`.

## Turn on Grok Voice

1. Put your xAI key in the `speech` entry above. Set the following in the deployment config.

   ```yaml
   voice:
     provider: grok-voice
     credential: deployment:speech
   ```

2. In your definitions repo, set the following in `voice/voice.yaml`. Replace the example price with
   your actual price per minute in US dollars. Set all four fields together so nixie can charge the
   right rate for the selected voice.

   ```yaml
   provider: grok-voice
   model: grok-voice-3.0
   voice: eve
   price_per_minute: 0.08
   ```

3. Merge the definitions and restart nixie. Allow WebSocket upgrades on `/rpc/calls/audio` through
   your reverse proxy. Use the same origin as the app so the browser sends its session cookie. Keep
   the API key on the server.

Start a call and speak when the app connects. If the app asks you to repeat a missed interruption,
speak again on the same call. When the assistant says goodbye you can keep talking for two seconds
after it finishes. Press **Hang up** to disconnect immediately.

If calls refuse to start, check the credential and price settings. If calls connect but lose audio,
check WebSocket forwarding. To return to GPT-Live, restore its key, deployment config and voice file
together and restart nixie.

## Let nixie ring you

nixie rings you through web push, so turn on
[notices](../architecture/channels/web-client.md#push-subscriptions-and-notices) with a
`channels.push` section, and turn notices on in each browser that should ring. Without that section,
nixie never rings.

To change how a ring behaves, set these keys in the `voice` section, then restart nixie. Set
`quiet_hours` in the deployment config, as
[defer](../architecture/policy/approvals.md#the-proposal-and-its-card) says.

```yaml
voice:
  provider: gpt-live
  credential: deployment:speech
  ring_seconds: 45 # an unanswered ring ends as missed after this
  ring_in_quiet_hours: false # true lets a ring through quiet_hours
  rings_per_hour: 3 # the most rings in an hour, after which nixie sends a message instead
```

Expect: when nixie rings, each browser with notices on shows "nixie is calling". Open that notice to
reach the answer screen. An open app shows nothing for a ring by itself.

To stop rings for a while, turn on the do not disturb switch on the call screen.

## Change the GPT-Live voice or lines

In `voice/voice.yaml` in your definitions repo, set the `voice` key to one of OpenAI's voice names,
such as `marin`. Set the holding line, the reconnect line and the other fixed lines in
`voice/lines.yaml`. A changed voice or line applies from the next call.

## When the GPT-Live key stops working

OpenAI refuses a revoked or expired key at the next `calls.connect`, and the call ends as `dropped`.
Replace the `speech` entry in the secrets file and restart nixie.
