import RFB from '@novnc/novnc';
import type { RawChannel } from '@novnc/novnc';
import { isRecord } from '@zgeoff/std';
import { buildPasteKeys } from './build-paste-keys.ts';
import { startHeldKeys } from './start-held-keys.ts';
import type { ScreenViewer, ViewerEvents } from './types.ts';
import { waitForFrame } from './wait-for-frame.ts';

// Shows the desktop's screen in the element, and sends what you do there while input is on.
export function startScreenViewer(target: HTMLElement, events: ViewerEvents): ScreenViewer {
  const channel = buildChannel(events.send);

  const viewer = new RFB(target, channel, { shared: true });

  const heldKeys = startHeldKeys(target);

  const listening = new AbortController();

  const state = { isOn: false, stopWaiting: (): void => {} };

  viewer.viewOnly = true;
  viewer.scaleViewport = true;
  viewer.focusOnClick = false;
  viewer.background = 'transparent';

  // The element is what a keyboard and a screen reader reach, and the viewer listens on its canvas.
  const passFocus = (): void => {
    if (state.isOn) {
      viewer.focus({ preventScroll: true });
    }
  };

  const hearConnect = (): void => {
    state.stopWaiting = waitForFrame(target, events.onShown);
  };

  const hearClipboard = (event: Event): void => {
    const detail: unknown = event instanceof CustomEvent ? event.detail : null;

    if (isRecord(detail) && typeof detail['text'] === 'string') {
      events.onCopy(detail['text']);
    }
  };

  const stop = (): void => {
    listening.abort();
    state.stopWaiting();
    heldKeys.stop();
    viewer.removeEventListener('connect', hearConnect);
    viewer.removeEventListener('disconnect', hearDisconnect);
    viewer.removeEventListener('clipboard', hearClipboard);

    takeFocusBack(target);

    // A viewer that ended by itself has closed the channel.
    if (channel.readyState === 'open') {
      viewer.disconnect();
    }
  };

  // Only a stream that the viewer can't read ends it, because the channel closes for nothing else.
  const hearDisconnect = (): void => {
    stop();

    events.onBroken();
  };

  target.addEventListener('focus', passFocus, { signal: listening.signal });
  viewer.addEventListener('connect', hearConnect);
  viewer.addEventListener('disconnect', hearDisconnect);
  viewer.addEventListener('clipboard', hearClipboard);

  return {
    receive: (bytes) => {
      channel.onmessage?.({ data: bytes });
    },
    setInput: (isOn) => {
      if (state.isOn === isOn) {
        return;
      }

      state.isOn = isOn;
      viewer.viewOnly = !isOn;
      viewer.focusOnClick = isOn;

      if (!isOn) {
        takeFocusBack(target);
      } else if (document.activeElement === target) {
        passFocus();
      }
    },
    paste: (text) => {
      // The Control of the paste itself is still down, and would turn each character into a shortcut.
      const pressAgain = heldKeys.lift();

      for (const keysym of buildPasteKeys(text)) {
        viewer.sendKey(keysym, '');
      }

      pressAgain();
    },
    stop,
  };
}

// nixie's own connection carries the bytes among its other messages, so the viewer gets a channel over
// it in place of a socket.
function buildChannel(send: ViewerEvents['send']): RawChannel {
  const channel: RawChannel = {
    protocol: '',
    readyState: 'open',
    binaryType: 'arraybuffer',
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,

    // The viewer writes its next message over the bytes it gave.
    send: (bytes) => {
      send(new Uint8Array(bytes));
    },
    close: () => {
      channel.readyState = 'closed';

      queueMicrotask(() => channel.onclose?.({}));
    },
  };

  return channel;
}

// The viewer's canvas goes with the viewer, and a keyboard would lose its place on the page with it.
function takeFocusBack(target: HTMLElement): void {
  if (document.activeElement !== target && target.contains(document.activeElement)) {
    target.focus({ preventScroll: true });
  }
}
