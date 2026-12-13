# What the caller hears through a voice relay

We compared two placements of the same WebSocket relay with Grok Voice 3.0 and the Eve voice. We ran
one relay beside headless Chromium and one in a temporary cloud sandbox through a private port
forward. The browser streamed the same synthetic speech at 24 kHz to both. The relay returned
invented tool results immediately. No other model wrote the answer.

## Time to the answer

We timed the first audible samples of the answer at the browser audio renderer from the end of the
caller's speech. We excluded spoken acknowledgements. Of 23 attempts, 22 completed. One connection
failed after we reused a temporary credential. We opened fresh sessions for the rest.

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
speech in 907 to 933 ms. The same local threshold also detected a copy of the reply attenuated by 20
dB. The interactive prototype waits for three consecutive loud frames and resumes after 1.25 seconds
if the provider never confirms speech. Measure that delay separately on a device.

## What remains untested

These samples cannot establish the cost of a relay in general. The browser output was muted, and no
physical microphone, phone speaker, WebRTC path or live task runner took part. Check missed quiet
speech and false pauses from room noise and echo before choosing a playback rule.
