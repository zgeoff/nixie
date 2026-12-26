// OpenRouter's own fields for the one upstream that may answer a request.
export function buildUpstreamPin(upstream: string) {
  return { order: [upstream], allow_fallbacks: false } as const;
}
