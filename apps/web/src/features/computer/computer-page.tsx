import { ErrorNote, Notice, Page, PageHeader, Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import { ignoreRejection } from '@zgeoff/std';
import type { ClipboardEvent, ReactNode, RefObject } from 'react';
import { use, useEffect, useId, useRef, useState } from 'react';
import { isMatching } from 'ts-pattern';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildPasteKeys } from './build-paste-keys.ts';
import { focusHandBack } from './focus-hand-back.ts';
import { STARTING, startLiveDesktop } from './start-live-desktop.ts';
import type { LiveDesktopRun } from './start-live-desktop.ts';
import { TakeOverRequestContext } from './take-over-request-context.ts';
import type { LiveDesktop, StartViewer } from './types.ts';

export interface ComputerPageProps {
  readonly startViewer: StartViewer;
}

const screen = css({
  aspectRatio: '16 / 10',
  backgroundColor: 'bg.card',
  minWidth: '0',
  maxHeight: '75dvh',
  '&:empty': { backgroundColor: 'bg.slip' },
  borderColor: 'border.card',
  borderRadius: 'panel',
  borderWidth: 'thin',
  overflow: 'hidden',
  width: '100%',

  // The viewer's canvas shows no ring of its own.
  '&:is(:focus-visible,:has(:focus-visible))': {
    outline: '3px solid',
    outlineColor: 'border.focus',
    outlineOffset: '3px',
  },
});

// A paste is typed key by key, so a long one would flood the connection to the desktop.
const MAX_PASTE_CHARACTERS = 2000;
const TOO_LONG = `That text is too long to paste. Paste up to ${String(MAX_PASTE_CHARACTERS)} characters at a time.`;

// Chromium on the desktop drops a typed character outside ASCII.
const UNTYPED = /[^\t\n\r -~]/u;

const LEFT_OUT =
  'Some characters did not reach the computer, such as accented letters. It takes plain ones only.';

// The assistant's desktop, live. You watch it, and take it over with a press.
export function ComputerPage(props: ComputerPageProps): ReactNode {
  const nixie = useNixieClient();
  const request = use(TakeOverRequestContext);
  const handBackButton = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const keyboardHint = useId();
  const screenRef = useRef<HTMLDivElement>(null);
  const run = useRef<LiveDesktopRun | null>(null);
  const isHoldingNow = useRef(false);
  const newestCopy = useRef(0);
  const [desktop, setDesktop] = useState<LiveDesktop>(STARTING);
  const [attempt, setAttempt] = useState(0);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  // the text the desktop copied that your browser would not put on your clipboard, for the button
  const [uncopied, setUncopied] = useState<string | null>(null);
  const takeOverPress = usePress('computer.take-over', desktop.connectionID);
  const handBackPress = usePress('computer.hand-back', desktop.connectionID);

  const takeOver = useMutation({
    mutationFn: (connectionID: string) => runOperation(takeOverPress, { connectionID }),
  });

  const handBack = useMutation({
    mutationFn: (connectionID: string) => runOperation(handBackPress, { connectionID }),
  });

  const startViewer = props.startViewer;
  const isHolding = desktop.holder === 'here';

  useEffect(() => {
    const element = screenRef.current;

    if (element === null) {
      return () => {};
    }

    const live = startLiveDesktop(nixie, {
      mode: 'control',
      target: element,
      startViewer,
      onChange: (next) => {
        isHoldingNow.current = next.holder === 'here';

        setDesktop(next);

        // Neither the copied text nor the notice outlives the hold.
        if (next.holder !== 'here') {
          newestCopy.current += 1;

          setUncopied(null);
          setPasteNotice(null);
        }
      },
      onCopy: (text) => {
        if (!isHoldingNow.current) {
          return;
        }

        const keep = (kept: string | null): void => {
          // the browser can answer after your hold ended
          if (isHoldingNow.current) {
            setUncopied(kept);
          }
        };

        ignoreRejection(copyText(text, newestCopy, keep), 'the text shows with a button');
      },
    });

    run.current = live;

    return () => {
      live.stop();

      setDesktop(STARTING);
    };
  }, [attempt, nixie, startViewer]);

  const connectionID = desktop.connectionID;
  const isHandingBack = handBack.isPending || handBack.isSuccess;

  const canTakeOver =
    desktop.status === 'watching' && desktop.holder === 'nobody' && !takeOver.isPending;

  const canWatchAgain = desktop.status === 'ended' || desktop.status === 'failed';
  const isOver = canWatchAgain || desktop.status === 'refused';

  const pressTakeOver = (): void => {
    if (connectionID !== null) {
      handBack.reset();
      takeOver.mutate(connectionID);
    }
  };

  useEffect(() => {
    if (
      !request.isAsked ||
      desktop.status !== 'watching' ||
      request.isChecking ||
      !request.isCurrent()
    ) {
      return;
    }

    request.clear();

    if (canTakeOver) {
      pressTakeOver();
    }
  });

  useClearedOnLeave(request.clear);

  const handlePaste = (event: ClipboardEvent): void => {
    const text = event.clipboardData.getData('text/plain');

    if (!isHolding || text === '') {
      return;
    }

    event.preventDefault();

    const isTooLong = buildPasteKeys(text).length > MAX_PASTE_CHARACTERS;
    const leftOut = UNTYPED.test(text) ? LEFT_OUT : null;
    const notice = isTooLong ? TOO_LONG : leftOut;

    setPasteNotice(notice);

    if (!isTooLong) {
      run.current?.paste(text);
    }
  };

  return (
    <Page width="split">
      <PageHeader
        actions={
          isOver ? null : (
            <>
              {isHolding ? (
                <Pressable
                  kind="plain"
                  size="medium"
                  label="Hand back"
                  ref={handBackButton}
                  aria-keyshortcuts="Control+Alt+."
                  disabled={handBack.isPending}
                  onClick={() => {
                    if (connectionID !== null) {
                      handBack.mutate(connectionID);
                    }
                  }}
                />
              ) : (
                <Pressable
                  kind="sky"
                  size="medium"
                  label="Take over"
                  disabled={!canTakeOver}
                  onClick={pressTakeOver}
                />
              )}
            </>
          )
        }
        facts={isOver ? null : <p role="status">{describeDesktop(desktop)}</p>}
        title="Computer"
        titleRef={title}
      />
      {isOver ? (
        <Notice
          action={
            canWatchAgain ? (
              <Pressable
                kind="sky"
                size="medium"
                label="Watch again"
                onClick={() => {
                  takeOver.reset();
                  handBack.reset();

                  setAttempt((earlier) => earlier + 1);

                  // this button goes once the computer connects again
                  title.current?.focus({ preventScroll: true });
                }}
              />
            ) : null
          }
          tone={canWatchAgain ? 'yellow' : 'plain'}
        >
          <p role="status">{describeDesktop(desktop)}</p>
        </Notice>
      ) : null}
      {takeOver.isPending && !isHolding && !isOver ? (
        <p role="status">The computer is yours once the assistant’s action ends.</p>
      ) : null}
      <PressWait press={takeOverPress} />
      <PressWait press={handBackPress} />
      {takeOver.isError && !isHolding && takeOver.variables === connectionID ? (
        <ErrorNote>{describeTakeOverError(takeOver.error)}</ErrorNote>
      ) : null}
      <PressError error={handBack.variables === connectionID ? handBack.error : null}>
        You did not hand the computer back.
      </PressError>
      {desktop.hasLostHold && !isHandingBack ? (
        <p role="status">Your hold on the computer ended.</p>
      ) : null}
      {pasteNotice === null ? null : <ErrorNote>{pasteNotice}</ErrorNote>}
      {uncopied === null ? null : (
        <Notice
          action={
            <Pressable
              kind="plain"
              size="small"
              label="Copy it"
              onClick={() => {
                ignoreRejection(
                  copyText(uncopied, newestCopy, setUncopied),
                  'the text keeps its button',
                );
              }}
            />
          }
          tone="yellow"
        >
          <p role="alert">The computer copied text that is not on your clipboard.</p>
        </Notice>
      )}
      {isHolding ? (
        <Notice tone="plain">
          <p id={keyboardHint}>
            Click or tab into the desktop to type or paste. While it has focus, your keys go there,
            including Tab and Escape. Press Ctrl+Alt+Period to focus Hand back, then Enter to return
            control.
          </p>
        </Notice>
      ) : null}
      <div
        aria-label="The computer's desktop"
        aria-describedby={isHolding ? keyboardHint : undefined}
        aria-busy={desktop.status !== 'watching'}
        hidden={isOver}
        className={screen}
        onKeyDownCapture={(event) => {
          focusHandBack(event.nativeEvent, handBackButton.current);
        }}
        onPaste={handlePaste}
        ref={screenRef}
        role="application"
        tabIndex={isHolding ? 0 : -1}
      />
    </Page>
  );
}

// Puts the text on your clipboard. A browser may refuse a write that no press asked for, and then the
// page keeps the text for a button.
// The answer to an older copy changes nothing once a newer one began.
async function copyText(
  text: string,
  newest: RefObject<number>,
  keep: (uncopied: string | null) => void,
): Promise<void> {
  newest.current += 1;

  const copy = newest.current;
  let uncopied: string | null = null;

  try {
    await navigator.clipboard.writeText(text);
  } catch {
    uncopied = text;
  }

  if (copy === newest.current) {
    keep(uncopied);
  }
}

// Drops the request once the page is gone for good. Later, because React takes a page down and up again
// at once in development.
function useClearedOnLeave(clear: () => void): void {
  const isOpen = useRef(false);
  const latest = useRef(clear);

  latest.current = clear;

  useEffect(() => {
    isOpen.current = true;

    return () => {
      isOpen.current = false;

      queueMicrotask(() => {
        if (!isOpen.current) {
          latest.current();
        }
      });
    };
  }, []);
}

const SENTENCES: Readonly<Record<LiveDesktop['status'], string>> = {
  idle: 'The computer is asleep.',
  unavailable: 'No computer. Set up a sandbox host to add one.',
  connecting: 'Connecting to the computer.',
  waking: 'The computer is waking.',
  watching: "Your input won't reach the computer until you take over.",
  moving: 'Your computer is moving to a new version.',
  ended: 'The connection to the computer ended.',
  failed: 'The computer can’t be watched right now.',
  refused: 'nixie refused the watch.',
};

function describeDesktop(desktop: LiveDesktop): string {
  if (desktop.holder === 'here') {
    return 'You have taken over the computer. Your keys and pointer reach it.';
  }

  if (desktop.holder === 'elsewhere') {
    return 'Another open page holds the computer. You can watch it here.';
  }

  return desktop.refusal ?? SENTENCES[desktop.status];
}

const TOO_LATE = { kind: 'sent', outcome: { kind: 'failed', tooLate: true } } as const;

// A take-over waits for the assistant's action to end, and its time passes when the action goes on.
function describeTakeOverError(error: Error): string {
  const lead = 'You did not take over the computer.';

  return error instanceof ActionFailureError && isMatching(TOO_LATE, error.result)
    ? `${lead} The assistant is mid-action. Try again in a moment.`
    : describePressError(lead, error);
}
