export interface ViewerEvents {
  readonly send: (bytes: Uint8Array<ArrayBuffer>) => void;

  // The desktop is on the page.
  readonly onShown: () => void;

  // Somebody copied text on the desktop.
  readonly onCopy: (text: string) => void;

  // The bytes come from no desktop, so nothing more is drawn.
  readonly onBroken: () => void;
}

export interface ScreenViewer {
  readonly receive: (bytes: Uint8Array) => void;

  // Sends the keys and the pointer of the page, or stops that. nixie lets them through only for the
  // page that holds the desktop.
  readonly setInput: (isOn: boolean) => void;

  // Types the text as keys.
  readonly paste: (text: string) => void;
  readonly stop: () => void;
}

// Draws the desktop's screen on the canvas, and sends what you do there while input is on.
export type StartViewer = (canvas: HTMLCanvasElement, events: ViewerEvents) => ScreenViewer;

// What the page shows of the live view.
export interface LiveDesktop {
  readonly status:
    | 'connecting'
    | 'waking'
    | 'watching'
    | 'moving'
    | 'ended'
    | 'failed'

    // nixie refused the watch, for the reason in the refusal
    | 'refused';
  readonly refusal: string | null;

  // Who holds the desktop: this page, another one, or nobody.
  readonly holder: 'here' | 'elsewhere' | 'nobody';

  // This page held the desktop, and no longer does.
  readonly hasLostHold: boolean;

  // Names this page's connection to nixie, or null while it has none.
  readonly connectionID: string | null;
}
