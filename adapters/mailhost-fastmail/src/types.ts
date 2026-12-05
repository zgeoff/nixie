export interface MailReadLimits {
  // the most bytes of raw mail one read holds at once
  readonly batchBytes: number;

  // a larger message is below Fastmail's own limit and above what the credential fetcher buffers,
  // so the host hands over a stand-in for it
  readonly readableBytes: number;
}
