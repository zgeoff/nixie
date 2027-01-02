import { BROWSER_WAIT_MS, CALL_KINDS, CALL_SUBJECT_TYPE, SPEECH_WAIT_MS } from '../constants.ts';
import { writeCallEnd } from '../end/write-call-end.ts';
import { writeOwedMinutes } from '../end/write-owed-minutes.ts';
import { readCall } from '../state/read-call.ts';
import { readReason } from '../state/read-reason.ts';
import type { CallParts, CallRow, SpeechAccount } from '../types.ts';
import { openSpeech } from './open-speech.ts';
import { readIsRuledOut } from './read-is-ruled-out.ts';
import { runMinutes } from './run-minutes.ts';
import { runSession } from './run-session.ts';
import type { CallStep } from './types.ts';

// A session that lasted this long worked, so the time to reconnect starts anew after it.
const WORKED_MS = 10_000;

// Carries a call from its first browser to its end. When the browser or the speech service drops, it
// waits for that side to come back. The browser joins first, so no paid session waits for one.
export async function runCarriedCall(
  parts: CallParts,
  step: CallStep,
  call: CallRow,
): Promise<void> {
  const clock = parts.options.clock;
  const over = AbortSignal.any([step.interrupted, step.stopped, parts.stopping]);
  const tools = parts.options.openTools(step, { list: 'fixed' });

  const work = new Set<Promise<void>>();

  const endAsDropped = async (): Promise<void> => {
    const isDenied = call.origin === null ? false : await readIsRuledOut(step, call.origin);

    await step.commit((tx) =>
      writeCallEnd(tx, parts, {
        callID: call.call_id,
        endedBy: 'dropped',
        ...(isDenied ? { isRuledOut: true } : {}),
      }),
    );
  };

  const done = new AbortController();

  const startMinutes = (): void => {
    work.add(runMinutes(parts, step, call, AbortSignal.any([over, done.signal])));
  };

  let isLive = call.live_at_ms !== null;

  if (isLive) {
    startMinutes();
  }

  // When a call gives up on the speech service, or null while nothing is wrong. A call that never
  // connected has one time for both sides.
  let untilMs = isLive ? null : clock.now() + SPEECH_WAIT_MS;

  try {
    while (!over.aborted) {
      const browser = await parts.browsers.waitFor(call.call_id, {
        limitMs: isLive ? BROWSER_WAIT_MS : Math.max(0, (untilMs ?? 0) - clock.now()),
        signal: over,
      });

      if (over.aborted) {
        return;
      }

      if (browser === null) {
        await endAsDropped();

        return;
      }

      untilMs ??= clock.now() + SPEECH_WAIT_MS;

      const opened = await openSpeech(parts, step, call, {
        tools,
        untilMs,
        signal: AbortSignal.any([over, browser.over]),
      });

      if (opened.kind !== 'opened') {
        const isBrowserGone = opened.kind === 'gave-up' && browser.over.aborted;

        if (opened.kind === 'key-refused') {
          // The record says that the call dropped, and only this tells the user what to check.
          browser.socket.send('key-refused');
        }

        if (!isBrowserGone && !over.aborted) {
          await endAsDropped();

          return;
        }

        continue;
      }

      await using speech = opened.session;

      const started = await writeConnected(parts, step, call.call_id, opened.accepted);

      if (started === null) {
        return;
      }

      if (!isLive) {
        isLive = true;

        startMinutes();
      }

      if (opened.context !== null) {
        speech.say(opened.context, 'background');
      }

      if (started.firstLine !== null) {
        speech.say(started.firstLine, 'aloud');
      }

      const sinceMs = clock.now();

      const ended = await runSession(parts, step, {
        callID: call.call_id,
        tools,
        browser,
        speech,
        given: opened.given,
        over,
        work,
      });

      if (ended === 'over') {
        return;
      }

      if (ended === 'ruled-out') {
        await endAsDropped();

        return;
      }

      if (ended === 'speech-gone') {
        // The browser is still here, and would go on as if you were heard.
        browser.socket.send('reconnecting');
      }

      if (ended !== 'speech-gone' || clock.now() - sinceMs >= WORKED_MS) {
        untilMs = null;
      }
    }
  } finally {
    done.abort();
    parts.goodbyes.delete(call.call_id);

    await Promise.all(work);
  }
}

interface Connected {
  // What the call says as the session opens, or null to wait for the user.
  readonly firstLine: string | null;
}

// Notes that the call has a speech session. The first one makes it live and charges its first minute.
// It gives null for a call that has ended meanwhile.
function writeConnected(
  parts: CallParts,
  step: CallStep,
  callID: string,
  accepted: SpeechAccount['accepted'],
): Promise<Connected | null> {
  return step.commit(async (tx) => {
    const call = await readCall(tx, callID);

    if (call === null || call.state === 'ended') {
      return null;
    }

    await accepted?.(tx.wired);

    const isFirst = call.live_at_ms === null;

    if (isFirst) {
      await writeOwedMinutes(tx, parts, { ...call, live_at_ms: tx.nowMs });
    }

    await tx.append({
      kind: CALL_KINDS.connected,
      subject: { type: CALL_SUBJECT_TYPE, id: callID },
      clear: { isFirst },
    });

    const settings = await parts.settings.read(tx);

    return { firstLine: isFirst ? await readReason(tx, call) : settings.values.reconnectLine };
  });
}
