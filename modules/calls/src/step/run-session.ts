import type { ToolSurface } from '@heynixie/agent';
import { toErrorFields } from '@heynixie/logger';
import { match } from 'ts-pattern';
import type { JoinedBrowser } from '../browser/create-browsers.ts';
import {
  AFTER_GOODBYE_MS,
  CALL_SUBJECT_TYPE,
  LONGEST_GOODBYE_MS,
  MOST_REQUESTS,
  MOST_TOOL_REPLIES,
  TAKE_RESULTS_MS,
  TICK_MS,
} from '../constants.ts';
import { countOwedMinutes } from '../end/count-owed-minutes.ts';
import { writeCallEnd } from '../end/write-call-end.ts';
import { writeOwedMinutes } from '../end/write-owed-minutes.ts';
import { CALL_MESSAGE_TYPES } from '../messages/call-message-types.ts';
import { readCall } from '../state/read-call.ts';
import type { CallParts, SpeechEvent, SpeechSession, ToolRequest } from '../types.ts';
import { createMailbox } from './create-mailbox.ts';
import { createSoundGate } from './create-sound-gate.ts';
import { isRuledOut } from './is-ruled-out.ts';
import { readIsRuledOut } from './read-is-ruled-out.ts';
import { readLineWords } from './read-line-words.ts';
import { readRefusedSubjects } from './read-refused-subjects.ts';
import { readWasGiven } from './read-was-given.ts';
import { runToolRequests } from './run-tool-requests.ts';
import type { CallStep, Given } from './types.ts';
import { writeToolUse } from './write-tool-use.ts';

interface SessionParts {
  readonly callID: string;
  readonly tools: ToolSurface;
  readonly browser: JoinedBrowser;
  readonly speech: SpeechSession;
  readonly given: Given;

  // The call or the step is over.
  readonly over: AbortSignal;

  // The tool work still running, which may outlive the session that asked for it.
  readonly work: Set<Promise<void>>;
}

// over: the call has ended, or the step has. browser-gone and speech-gone: the call goes on without that
// side. ruled-out: a rule denies the speech service. renew: the session holds words that were forgotten.
export type SessionEnd = 'over' | 'browser-gone' | 'speech-gone' | 'ruled-out' | 'renew';

type Happening =
  | { readonly kind: 'speech'; readonly event: SpeechEvent }
  | { readonly kind: 'ended'; readonly end: SessionEnd }
  | { readonly kind: 'tick' }
  | { readonly kind: 'forgot' }
  | { readonly kind: 'took-results' }
  | { readonly kind: 'goodbye-over'; readonly timer: AbortController };

// Carries the sound between the browser and the speech service until one of the two goes or the call
// ends, and does what the speech model asks.
export async function runSession(
  parts: CallParts,
  step: CallStep,
  session: SessionParts,
): Promise<SessionEnd> {
  const clock = parts.options.clock;
  const callID = session.callID;
  const threadID = step.thread.id;
  const copies = [{ type: CALL_SUBJECT_TYPE, id: callID }];

  const done = new AbortController();

  const over = AbortSignal.any([done.signal, session.over]);
  const mail = createMailbox<Happening>();
  const gate = createSoundGate(session.browser, clock, over);

  // The timer that ends the call after a goodbye, or null while nobody has said one.
  const goodbye: { timer: AbortController | null } = { timer: null };
  let toolReplies = 0;

  const end = (why: SessionEnd): void => {
    mail.put({ kind: 'ended', end: why });
  };

  const startGoodbye = async (afterMs: number): Promise<void> => {
    goodbye.timer?.abort();

    const timer = new AbortController();

    goodbye.timer = timer;

    await clock.sleep(afterMs, AbortSignal.any([timer.signal, over]));

    if (!timer.signal.aborted && !over.aborted) {
      mail.put({ kind: 'goodbye-over', timer });
    }
  };

  const callOffGoodbye = (): void => {
    goodbye.timer?.abort();
    goodbye.timer = null;

    parts.goodbyes.delete(callID);
  };

  const endAfterGoodbye = async (): Promise<SessionEnd> => {
    await step.commit((tx) => writeCallEnd(tx, parts, { callID, endedBy: 'nixie' }));

    return 'over';
  };

  const passEvents = async (): Promise<void> => {
    try {
      for await (const event of session.speech.events) {
        mail.put({ kind: 'speech', event });
      }
    } catch (error) {
      // The session closes with the browser and with the call too, and neither is a drop of the service.
      if (!over.aborted && !session.browser.over.aborted) {
        parts.log('calls.speech_dropped', { callID, ...toErrorFields(error) });
      }

      if (isRuledOut(error)) {
        end('ruled-out');
      }
    }

    end('speech-gone');
  };

  const passTicks = async (): Promise<void> => {
    while (!over.aborted) {
      await clock.sleep(TICK_MS, over);

      mail.put({ kind: 'tick' });
    }
  };

  const watchForgets = (): void => {
    onAbort(step.forgotten(session.given.forgetSeq), () => {
      mail.put({ kind: 'forgot' });
    });
  };

  const answerRequests = async (id: string, requests: readonly ToolRequest[]): Promise<void> => {
    const results = await runToolRequests(requests, {
      tools: session.tools,
      threadID,
      given: session.given,
      keep: async (request, used) => {
        const named = await readRefusedSubjects(step, session.tools, request);
        const kept = await step.commit((tx) => writeToolUse(tx, callID, { ...used, named }));

        // From here on a forget finds it, whether the service has taken it yet or not.
        if (kept.kind === 'kept') {
          session.given.toolUseIDs.add(kept.eventID);
        }

        return kept;
      },
      signal: session.over,
      sessionOver: over,
    });

    if (results === null || over.aborted) {
      return;
    }

    const late = new AbortController();

    const giveResults = async (): Promise<boolean> => {
      await session.speech.giveResults(id, results.texts);

      late.abort();

      return true;
    };

    const waitTooLong = async (): Promise<boolean> => {
      await clock.sleep(TAKE_RESULTS_MS, AbortSignal.any([late.signal, over]));

      return late.signal.aborted;
    };

    const taken = await Promise.race([giveResults(), waitTooLong()]);

    if (!taken) {
      end('speech-gone');

      return;
    }

    session.given.sources.push(...results.sources);
    session.given.items.push(...results.items);
    mail.put({ kind: 'took-results' });
  };

  const startAnswer = (id: string, requests: readonly ToolRequest[]): void => {
    const answer = async (): Promise<void> => {
      try {
        await answerRequests(id, requests);
      } catch (error) {
        if (!over.aborted) {
          parts.log('calls.results_failed', { callID, ...toErrorFields(error) });

          end('speech-gone');
        }
      }
    };

    // It stays in the set once it is over, since a call asks for few.
    session.work.add(answer());
  };

  const hearEvent = (event: SpeechEvent): Promise<SessionEnd | null> =>
    match(event)
      .with({ kind: 'sound' }, (sound) => {
        gate.send(sound.bytes);

        return Promise.resolve(null);
      })
      .with({ kind: 'signal' }, (signal) => {
        gate.send(signal.text);

        return Promise.resolve(null);
      })
      .with({ kind: 'started' }, () => {
        toolReplies = 0;

        callOffGoodbye();

        return Promise.resolve(null);
      })
      .with({ kind: 'heard' }, async (heard) => {
        if (heard.text.trim() !== '') {
          const messageID = await step.commit((tx) => tx.hear({ text: heard.text, copies }));

          session.given.messageIDs.add(messageID);
        }

        return null;
      })
      .with({ kind: 'spoke' }, async (spoke) => {
        if (spoke.text.trim() !== '') {
          const messageID = await step.commit((tx) =>
            tx.say({ text: spoke.text, copies, ...(spoke.isCutShort ? { isCutShort: true } : {}) }),
          );

          session.given.messageIDs.add(messageID);
        }

        return null;
      })
      .with({ kind: 'asks' }, (asked) => {
        toolReplies += 1;

        if (asked.requests.length > MOST_REQUESTS || toolReplies > MOST_TOOL_REPLIES) {
          parts.log('calls.too_many_tools', { callID });

          return Promise.resolve('speech-gone' as const);
        }

        if (goodbye.timer === null) {
          startAnswer(asked.id, asked.requests);
        }

        return Promise.resolve(null);
      })
      .with({ kind: 'quiet' }, () => {
        toolReplies = 0;

        if (goodbye.timer !== null) {
          void startGoodbye(AFTER_GOODBYE_MS);
        }

        return Promise.resolve(null);
      })
      .exhaustive();

  // Charges the minute that has begun, and passes on what came to the thread since the last look.
  const runTick = async (): Promise<SessionEnd | null> => {
    const messages = await step.unread();

    // The call's own end comes this way too, and the next step reads it.
    if (messages.some((message) => CALL_MESSAGE_TYPES.closing.is(message))) {
      return 'over';
    }

    const known = await step.commit((tx) => readCall(tx, callID));

    const isMinuteDue = known !== null && countOwedMinutes(known, clock.now()) > 0;

    // The network looks at the rules once a minute, at a time of its own. This look comes before each
    // charge, so a rule that denies the service is never followed by one.
    if (isMinuteDue) {
      const isDenied = await readIsRuledOut(step, parts.options.speech.origin);

      if (isDenied) {
        return 'ruled-out';
      }
    }

    const lines = await step.commit(async (tx) => {
      const call = await readCall(tx, callID);

      if (call !== null) {
        await writeOwedMinutes(tx, parts, call);
      }

      const words: string[] = [];

      for (const message of messages) {
        const line = await readLineWords(parts, tx.wired, message, threadID);

        if (line !== null) {
          words.push(line.text);
        }
      }

      await tx.take(messages);

      return words;
    });

    for (const message of messages) {
      session.given.messageIDs.add(message.id);
    }

    for (const words of lines) {
      session.speech.say(`Background information only: ${JSON.stringify(words)}`, 'background');
    }

    return null;
  };

  const lookForForgotten = async (): Promise<SessionEnd | null> => {
    const seen = await step.commit(async (tx) => ({
      wasGiven: await readWasGiven(tx, session.given),
      forgetSeq: await tx.readLastForgetSeq(),
    }));

    if (seen.wasGiven) {
      return 'renew';
    }

    session.given.forgetSeq = seen.forgetSeq;

    watchForgets();

    return null;
  };

  const passOn = (happening: Happening): Promise<SessionEnd | null> =>
    match(happening)
      .with({ kind: 'speech' }, (speech) => hearEvent(speech.event))
      .with({ kind: 'ended' }, (ended) =>
        ended.end === 'speech-gone' && goodbye.timer !== null
          ? endAfterGoodbye()
          : Promise.resolve(ended.end),
      )
      .with({ kind: 'tick' }, runTick)
      .with({ kind: 'forgot' }, lookForForgotten)
      .with({ kind: 'took-results' }, () => {
        if (parts.goodbyes.has(callID)) {
          void startGoodbye(LONGEST_GOODBYE_MS);
        }

        return Promise.resolve(null);
      })
      .with({ kind: 'goodbye-over' }, (played) =>
        played.timer === goodbye.timer ? endAfterGoodbye() : Promise.resolve(null),
      )
      .exhaustive();

  onAbort(session.over, () => {
    end('over');
  });

  onAbort(session.browser.over, () => {
    end('browser-gone');
  });

  session.browser.listen((data) => {
    if (typeof data === 'string') {
      session.speech.noteBrowser(data);
    } else {
      session.speech.hear(data);
    }
  });

  watchForgets();
  void passEvents();
  void passTicks();

  try {
    let ended: SessionEnd | null = null;

    while (ended === null) {
      const happening = await mail.take();

      ended = await passOn(happening);
    }

    return ended;
  } finally {
    done.abort();
  }
}

function onAbort(signal: AbortSignal, work: () => void): void {
  if (signal.aborted) {
    work();
  }

  signal.addEventListener('abort', work, { once: true });
}
