// A stored event that its kind's parser can't take. It names the field and never the value, because
// the message reaches a terminal and a log.
export class UnreadableEventError extends Error {
  override readonly name = 'UnreadableEventError';

  readonly eventKind: string;

  // The path of the first field that doesn't fit, such as cause.0.id. Empty when the whole of what
  // was stored is no object.
  readonly field: string;

  constructor(eventKind: string, field: string) {
    super(`${eventKind} has no usable ${field === '' ? 'content' : field}`);

    this.eventKind = eventKind;
    this.field = field;
  }
}
