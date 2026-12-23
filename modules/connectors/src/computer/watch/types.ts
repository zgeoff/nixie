// What a watch needs from the viewer's socket.
export interface WatchSocket {
  readonly send: (bytes: Uint8Array) => void;

  // Closes the socket; the watch calls it when the stream ends or the viewer breaks the protocol.
  // It names moving when the computer's disk moves, so the viewer knows to try again.
  readonly close: (reason?: 'moving') => void;
}

// The watch as the socket's owner drives it.
export interface WatchConnection {
  // the viewer's bytes, as the socket received them
  readonly receive: (bytes: Uint8Array) => void;

  // Drops the viewer's key and pointer messages still queued in the server and the guest, and
  // releases each key and button that the viewer's input left pressed. The hold of the viewer's
  // device has ended, so none of its input passes after this.
  readonly releaseInput: () => void;

  // Closes the socket once the release of that input has gone out. The hold ended, so every viewer
  // of the holder's device learns it from the stream's end. The optional hand-back completion
  // only affects the notice sent to the assistant. It never delays closing the stream.
  readonly closeAfterRelease: (handBack?: Promise<void>) => void;

  // The socket closed or its session ended. Frames stop, and the watch releases the sandbox. Safe to
  // call more than once.
  readonly end: () => void;
}
