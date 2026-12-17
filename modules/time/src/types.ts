export interface TimeOptions {
  // The IANA zone that local time uses, such as Australia/Sydney, read on each call.
  readonly zone: () => string;
}
