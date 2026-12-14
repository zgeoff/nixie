# Set up voice calls

Use Grok Voice to talk to your assistant through a browser. The speech model answers directly and
can ask nixie to use tools. See [how calls work](../architecture/channels/calls.md).

## Before you start

- Get an xAI API key. Check the provider's retention terms before calling.
- The provider receives live microphone audio, the persona, tool descriptions, call briefs and tool
  results, including any text history it requests.
- Check out your definitions repo. Make sure `nixie.yaml` holds `format: 5`.

## Add the key

Keep your xAI key on the server. Only the host sends it to xAI.

1. Open your sops secrets file for editing.
2. Under `connector_credentials`, add `xai_voice` with your xAI API key. Use a separate entry so a
   change of provider cannot send the previous key to xAI.

   ```yaml
   connector_credentials:
     xai_voice: <speech_api_key>
   ```

## Turn on Grok Voice

1. Remove `models.roles.call` if present. The speech provider answers directly, and the conversation
   profile writes the closing report. In the deployment config, add or replace the `voice` section.

   ```yaml
   voice:
     provider: grok-voice
     credential: deployment:xai_voice
   ```

2. In your definitions repo, edit `voice/voice.yaml`. Replace the example price with your actual
   price per minute in US dollars. Set all four fields together so nixie can charge the right rate
   for the selected voice. The call budgets count started minutes. Check
   [xAI pricing](https://docs.grok.com/developers/pricing) for separate text input charges. Those
   charges can bring your invoice above the call budgets.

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

If calls refuse to start, check the xAI credential and price settings. If calls connect but lose
audio, check WebSocket forwarding. A missing key leaves the server running with calls unavailable.
Replace a revoked key in the secrets file and restart nixie.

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
  provider: grok-voice
  credential: deployment:xai_voice
  ring_seconds: 45 # an unanswered ring ends as missed after this
  ring_in_quiet_hours: false # true lets a ring through quiet_hours
  rings_per_hour: 3 # the most rings in an hour, after which nixie sends a message instead
```

When nixie rings, each browser with notices on shows "nixie is calling". Open that notice to reach
the answer screen. An open app shows nothing for a ring by itself.

To stop rings for a while, turn on the do not disturb switch on the call screen.

## Change the voice or notices

Choose a supported xAI voice in `voice/voice.yaml`. In `voice/lines.yaml`, set `reconnect` and
`budget` to the lines the assistant should say after reconnecting or when a budget runs out. Remove
`hold_after_ms` from the voice file and remove `holding`, `couldnt_finish` and `needs_approval` from
the lines file. Merge the changes before the next call.
