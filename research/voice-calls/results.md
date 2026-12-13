# What the caller hears through a voice relay

## Setup

Use the repository's pinned Bun version. The prototype uses Grok Voice 3.0 with the Eve voice and
sends 20 ms frames at 24 kHz. The browser trials used Chromium with an invented caller.

We compared two placements of the same WebSocket relay with Grok Voice 3.0 and the Eve voice. We ran
one relay beside headless Chromium and one in a temporary cloud sandbox through a private port
forward. The browser streamed the same synthetic speech at 24 kHz to both. The relay returned
invented tool results immediately. No other model wrote the answer.

## Time to the answer

We measured the delay from the end of the caller's speech until the browser's audio renderer
produced the first audible samples of the answer. We excluded spoken acknowledgements. Of 23
attempts, 22 completed. One connection failed after we reused a temporary credential. We opened
fresh sessions for the rest.

| Question                                                | Local relay    | Cloud relay    |
| ------------------------------------------------------- | -------------- | -------------- |
| Why does the sky turn orange at sunset?                 | 1.08 s         | 1.11 s         |
| What's on Friday, with a spoken acknowledgement?        | 3.53 s         | 3.43 s         |
| What's on Friday, with silent tool calls?               | 1.64 s         | 1.78 s         |
| Which train and platform, with spoken acknowledgements? | 8.12 s         | 7.62 s         |
| Which train and platform, with silent tool calls?       | 1.93 to 2.04 s | 1.93 to 2.21 s |

In all six silent train trials the model gave the correct final answer. In three, it also requested
a platform before receiving the train code. The trial returned an unknown result for a wrong code.
The interactive prototype refuses even a correct guess in the same round.

## Interruptions

In four trials a single loud frame triggered a local pause in 43 to 48 ms. The provider signalled
speech in 907 to 933 ms. At the same threshold, the browser detected a copy of the reply even after
we reduced its volume by 20 dB.

The interactive prototype samples 300 ms of room sound locally while connecting. It filters low
rumble and asks the browser to suppress noise and echo without automatic gain. During a call the
browser forwards every processed microphone frame with the same 60 ms delay unless the caller mutes.

After about 100 ms of overlap the browser starts lowering playback to 55% amplitude. At 300 ms it
begins a 150 ms fade to silence. It signals an interruption at 460 ms. Short noises can dip the
volume without ending a reply. Four frames with a repeating pitch can keep a short word eligible
through the delay. The relay then submits the buffered speech after the caller falls quiet.

In a browser replay with a simulated relay, all five short speech clips triggered an interruption. A
190 ms burst of filtered noise and a steady fan did not. We did not test a real throat clear. The
detector can mistake a pitched sound for a word or miss an unvoiced command.

We also tried two synthetic fan sounds that repeatedly interrupted playback. We now require two
frames that sound like speech before treating a brief pitch as a word. A continuous tone with short
swells no longer interrupted. With a 1 Hz beat we counted one interruption in ten seconds instead of
four. The detector now remembers enough levels to recognize two cycles of that beat.

We mixed a quiet recording with synthetic fan noise. At half volume, the earlier microphone gate
discarded 25 of 87 frames containing speech. At quarter volume, it discarded 76. With the gate
removed, the browser forwarded all 87 at both levels. In a live call, the provider detected no
speech during eight seconds of fan noise alone. In separate calls it answered a quiet question, used
the calendar tool over fan noise and detected a spoken interruption.

## Short phrases

We played five synthetic clips at the start of separate calls. Grok detected all five. During a
story it detected only two of the same five clips with automatic turn detection. The browser could
pause the story and resume it without a new user turn.

We switched to manual turn detection when Grok began sending audio. We waited for the provider to
commit the interruption before asking for one response. All five clips prompted a new response. We
also tested two quieter interruptions, a request over fan noise and a follow-up after playback.
These were individual trials. A new response can continue the story if the caller simply agrees.

## Untested

We can't tell how much delay a relay adds in general. We muted the browser and used no physical
microphone, phone speaker, WebRTC connection or live task runner. Before choosing when to pause
playback, [try the prototype](README.md) and check whether the browser misses quiet speech or pauses
because of room noise or echo.

The prototype stops playback locally when interrupted. The provider may still refer to words the
caller never heard. Ask it to repeat the answer if this happens.
