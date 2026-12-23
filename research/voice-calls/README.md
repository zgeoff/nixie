# Spike: voice calls through a relay

Try interrupting Grok Voice while the server handles tool requests. The browser can pause playback
locally before the provider detects speech. We used synthetic speech for the
[measurements](results.md). Try headphones and a loudspeaker to check whether echo pauses a reply on
the device.

## Question

Can the server run tools while the caller interrupts a spoken answer without waiting for the
provider to detect speech?

## Answer

- In the first trial the browser paused in 43 to 48 ms. The provider took 907 to 933 ms.
- Steady noise could interrupt the first trial. The browser now measures the room during connection,
  lowers playback when it detects changing speech levels and pauses for sustained speech.
- During playback, the browser signals when speech overlaps a reply and when the caller falls quiet.
  The relay submits the interruption once. Between replies Grok detects turns automatically.

Test that rule on a phone before replacing the call runner.

## Run it

From the repository root, install the pinned dependencies with `bun install --frozen-lockfile`. Use
a shell with access to the speech provider's API key. A call sends microphone audio to the provider
and costs money. The microphone stays open between words until you mute or hang up. Use invented
details. The trial never connects to a nixie deployment.

```sh
cd research/voice-calls
bun test ./tools.test.ts ./interrupt.test.js ./audio.test.js ./turns.test.ts
bun run --cwd ../.. typecheck
op read 'op://<vault>/<item>/<field>' | bun server.ts
```

Open [the call screen](http://127.0.0.1:27465) and choose **Start call**. Allow microphone access.
The server accepts one call at a time, up to five calls of three minutes each, and exits after one
hour. Set `TRIAL_SINGLE_CALL=1` for one call. Press Ctrl+C to stop the server.

For a phone trial, put the loopback server behind a private HTTPS reverse proxy on the same host.
Set `TRIAL_ORIGIN` to its HTTPS origin without a trailing slash and `TRIAL_USER` to the allowed
login. Use a proxy that preserves the host and sets `Tailscale-User-Login` from the signed-in user,
overwriting any client value. Keep the listener on loopback.

Try these examples with the [trial setup](results.md#setup).

- Start a fresh call and ask about Friday. Expect a pottery class at 2 pm.
- Ask for the platform of the second train in the text conversation. Expect Maple Bay and platform
  seven. The relay refuses a platform lookup made before it returns the two train codes.
- Let the browser sample the room until it shows **Listening**. Ask for a story. Try a short
  acknowledgement and then interrupt with a question. Check how smoothly the volume changes.
- Mute, speak and unmute. Check that the microphone stops sending speech while muted.

The relay simulates a calendar, recent text, platform lookup and starting a task. It keeps no
transcript or recording on disk. It never reads real messages, starts a task or changes a calendar.

If a reply cuts out, select **Mark interruption**. After hanging up, select **Save call log** before
you start another call. You can compare each marker with microphone and playback levels, the
detection threshold, volume changes and events from the browser and relay. The browser keeps these
details in memory until you start another call or leave the page. The download contains no audio or
transcript.

## Results

See [answer times and interruptions](results.md). Check [echo](results.md#untested) on a phone.
