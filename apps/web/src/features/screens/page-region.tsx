import { SCREEN_FILES_PATH, VIEW_TIMES, parseFrameMessage } from '@heynixie/screen-page';
import type { FrameMessage, ScenePage } from '@heynixie/screen-page';
import { ignoreRejection } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import type { PageNotice, ScreenFeed } from './types.ts';

export interface PageRegionProps {
  readonly region: string;
  readonly page: ScenePage;
  readonly feed: ScreenFeed;
  readonly onSend: (event: Extract<FrameMessage, { readonly type: 'event' }>) => void;

  // The frame saw a touch, which never reaches the page around it.
  readonly onTouch: () => void;
}

// How long after a load the script of a page has to say anything.
const LEFT_AFTER_MS = 2000;
const frameStyle = css({ border: '0', display: 'block', height: '100%', width: '100%' });

// A widget's page in its frame. The frame has no session and an origin of its own, so it can only post
// messages here, and this answers those of its own window alone.
export function PageRegion(props: PageRegionProps): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null);
  const [readyCount, setReadyCount] = useState(0);
  const [viewID] = useState(() => crypto.randomUUID());

  // set once the page sent its frame to another address
  const [hasLeft, setHasLeft] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // what came for the page before its script was ready
  const waiting = useRef<PageNotice[]>([]);
  const feed = props.feed;
  const shownID = props.page.shownID;
  const revision = props.page.revision;
  const inputs = props.page.inputs;
  const inputKey = props.page.inputKey;

  const handleMessage = (message: FrameMessage): void => {
    clearTimeout(leaving.current);

    match(message)
      .with({ type: 'ready' }, () => {
        setReadyCount((count) => count + 1);
      })
      .with({ type: 'touch' }, props.onTouch)
      .with({ type: 'status' }, (status) => {
        if (status.inputKey === inputKey) {
          feed.setView(viewID, { shownID, inputKey, handlers: status.handlers });
        }
      })
      .with({ type: 'data' }, (asked) => {
        ignoreRejection(
          answerData(feed, frame.current?.contentWindow, { shownID, ...asked }),
          'a refused read goes to the frame as a code',
        );
      })
      .with({ type: 'error' }, (failure) => {
        feed.reportError({ shownID, revision }, failure.message);
      })
      .with({ type: 'event' }, props.onSend)
      .exhaustive();
  };

  const latest = useRef(handleMessage);

  // before the frame's first script can post
  useLayoutEffect(() => {
    latest.current = handleMessage;
  });

  useLayoutEffect(() => {
    const listen = (event: MessageEvent<unknown>): void => {
      if (event.source === null || event.source !== frame.current?.contentWindow) {
        return;
      }

      const parsed = parseFrameMessage(event.data);

      if (parsed.kind === 'message') {
        latest.current(parsed.message);
      } else if (parsed.kind === 'refused') {
        feed.reportError({ shownID, revision }, parsed.reason);
      }
    };

    globalThis.addEventListener('message', listen);

    return () => {
      globalThis.removeEventListener('message', listen);
    };
  }, [feed, shownID, revision]);

  useEffect(() => {
    if (readyCount > 0) {
      post(frame.current?.contentWindow, { type: 'inputs', data: inputs, inputKey });
    }
  }, [readyCount, inputs, inputKey]);

  useEffect(() => {
    const isReady = readyCount > 0;

    const pass = (notice: PageNotice): void => {
      if (notice.shownID !== shownID) {
        return;
      }

      if (!isReady) {
        waiting.current.push(notice);

        return;
      }

      const message =
        notice.kind === 'message'
          ? { type: 'message', data: notice.data }
          : { type: 'data-changed', url: notice.url };

      post(frame.current?.contentWindow, message);
    };

    if (isReady) {
      const early = waiting.current;

      waiting.current = [];

      for (const notice of early) {
        pass(notice);
      }
    }

    return feed.subscribeToNotices(pass);
  }, [feed, readyCount, shownID]);

  // nixie forgets a page that it hasn't heard of in a while
  useEffect(() => {
    const timer = setInterval(() => {
      post(frame.current?.contentWindow, { type: 'inspect' });
    }, VIEW_TIMES.reportMs);

    return () => {
      clearInterval(timer);
      clearTimeout(leaving.current);

      feed.setView(viewID, null);
    };
  }, [feed, viewID]);

  // The policy of this page refuses each other address, so the frame then holds an error of the
  // browser, which loads too and answers nothing. A page of ours answers, or says that it is ready. Its
  // ready message can come before the load of its frame, because the two may run in processes apart.
  const handleLoad = (): void => {
    clearTimeout(leaving.current);
    post(frame.current?.contentWindow, { type: 'inspect' });

    leaving.current = setTimeout(() => {
      setHasLeft(true);

      feed.setView(viewID, null);

      feed.reportError(
        { shownID, revision },
        'The page tried to open another address, so it was closed.',
      );
    }, LEFT_AFTER_MS);
  };

  if (hasLeft) {
    return null;
  }

  return (
    <iframe
      className={frameStyle}
      onLoad={handleLoad}
      ref={frame}
      referrerPolicy="no-referrer"
      sandbox="allow-scripts"
      src={`${SCREEN_FILES_PATH}${props.page.path}`}
      title={props.page.name}
    />
  );
}

interface DataAsk {
  readonly shownID: string;
  readonly id: number;
  readonly url: string;
}

async function answerData(
  feed: ScreenFeed,
  target: Window | null | undefined,
  ask: DataAsk,
): Promise<void> {
  const answer = await feed.readData(ask.shownID, ask.url);

  if (answer.kind === 'refused') {
    post(target, { type: 'data-result', id: ask.id, ok: false, code: answer.code });

    return;
  }

  const { kind: _kind, ...value } = answer;

  post(target, { type: 'data-result', id: ask.id, ok: true, value });
}

// The frame's origin is opaque, so no address names it. Only this window holds the frame.
function post(target: Window | null | undefined, message: Readonly<Record<string, unknown>>): void {
  target?.postMessage({ nixie: true, ...message }, '*');
}
