// The API sends a keepalive into a quiet live stream every keepAliveMs, and a client treats a stream
// with no byte for idleLimitMs as dead, so three keepalives in a row can go missing first.
export const liveStreamTiming = { keepAliveMs: 5000, idleLimitMs: 15_000 } as const;
