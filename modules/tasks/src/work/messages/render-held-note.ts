export interface HeldMessage {
  // The receiver, as the sender knows it.
  readonly to: string;
  readonly times: number;
  readonly ownerName: string;
}

// What a sender reads when its message came past the limit on messages that threads wake each other
// with.
export function renderHeldNote(held: HeldMessage): string {
  return [
    `Delivered to ${held.to}.`,
    `It did not wake them, because this exchange reached ${String(held.times)} messages with no message from ${held.ownerName}, timer or outside event.`,
    'They will read it at their next wake, with any earlier messages.',
    'Sending it again adds to the count and does not deliver it sooner.',
  ].join(' ');
}
