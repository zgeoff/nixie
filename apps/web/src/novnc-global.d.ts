// noVNC ships plain JavaScript with no types, so this declares the part that the computer page uses.
declare module '@novnc/novnc' {
  interface RFBOptions {
    readonly shared?: boolean;
  }

  interface ChannelMessage {
    readonly data: Uint8Array;
  }

  // What noVNC reads and writes of a socket. It sets the handlers itself.
  export interface RawChannel {
    readonly protocol: string;
    readyState: string;
    binaryType: string;
    onopen: (() => void) | null;
    onmessage: ((event: ChannelMessage) => void) | null;
    onclose: ((event: object) => void) | null;
    onerror: ((event: object) => void) | null;
    send: (bytes: Uint8Array) => void;
    close: () => void;
  }

  interface Viewer extends EventTarget {
    viewOnly: boolean;
    scaleViewport: boolean;
    focusOnClick: boolean;
    background: string;

    disconnect: () => void;
    focus: (options?: FocusOptions) => void;
    blur: () => void;
    sendKey: (keysym: number, code: string) => void;
  }

  const RFB: new (target: HTMLElement, channel: RawChannel, options?: RFBOptions) => Viewer;

  export default RFB;
}
