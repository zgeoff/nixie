// Bun honours idleTimeout on a unix socket, but its types declare it only for a host and port.
declare module 'bun' {
  namespace Serve {
    interface UnixServeOptions<WebSocketData> {
      idleTimeout?: number;
    }
  }
}
