export interface ReplyLimits {
  readonly isHead: boolean;

  // counted after decompression
  readonly maxBytes: number;
  readonly signal: AbortSignal;

  // called as the reply begins, and at each part of its body as it was sent
  readonly noteHeard: () => void;
}
