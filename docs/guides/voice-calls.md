# Set up voice calls

Give nixie an OpenAI API key for GPT-Live, turn on the `voice` section of its config, and set the
price of a call minute in your definitions. nixie then creates a speech session for each call. Start
a call from the call screen in the app. For how a call runs, read the
[calls](../architecture/channels/calls.md) doc.

## Before you start

- An OpenAI API key with access to GPT-Live. A host outside the US and the EU can run calls: test
  sessions from a host in Australia worked. When OpenAI refuses your host's session request, the
  call ends before it connects.
- Your audio goes to OpenAI. OpenAI keeps each call for 30 days for abuse monitoring.
- A checkout of your definitions repo whose `nixie.yaml` holds `format: 5`.

## Add the key

nixie holds the key in the secrets file and never sends it to a device or to the model. The key
reaches OpenAI only from the host.

1. Open your sops secrets file for editing.
2. Add an entry under `connector_credentials`:

   ```yaml
   connector_credentials:
     speech: <openai_api_key>
   ```

   `<openai_api_key>` is your OpenAI API key.

## Turn on voice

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

## Change the voice or the lines

In `voice/voice.yaml` in your definitions repo, set the `voice` key to one of OpenAI's voice names,
such as `marin`. Set the holding line, the reconnect line and the other fixed lines in
`voice/lines.yaml`. A changed voice or line applies from the next call.

## When the key stops working

OpenAI refuses a revoked or expired key at the next `calls.connect`, and the call ends as `dropped`.
Replace the `speech` entry in the secrets file and restart nixie.
