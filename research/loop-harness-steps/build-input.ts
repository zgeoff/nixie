import type {
  AnswerMessage,
  ImageMarker,
  InputBlock,
  InputMessage,
  LogRecord,
  ModelInput,
  StepCall,
  StepState,
} from './types.ts';

export type BuiltInput =
  | { status: 'ready'; input: ModelInput }
  | { status: 'open_round'; message: number }
  | { status: 'no_opening' };

// Builds one model input from the transcript records alone: the newest opening record, and each
// input record and message record after it. It reads no other record, no clock and no state in
// memory, and it makes no ID, so equal records give equal inputs.
export function buildInput(records: readonly LogRecord[]): BuiltInput {
  const opening = records.findLast((record) => record.kind === 'model.transcript_opened');

  if (opening === undefined) {
    return { status: 'no_opening' };
  }

  const later = records.filter(
    (record) => record.seq > opening.seq && (record.kind === 'model.input_added' || record.kind === 'model.message'),
  );
  const cut = later.findLast((record) => record.payload.source === 'images');
  const cutFrom = cut === undefined ? 0 : (cut.payload.from as number);
  const markers = (cut?.erasable.markers as ImageMarker[] | undefined) ?? [];

  // A marker names the image it stands for by its record and its place among that record's images.
  // The order in which the builder reaches the records therefore changes no marker.
  function renderMessages(record: LogRecord): InputMessage[] {
    const messages = (record.erasable.messages as InputMessage[] | undefined) ?? [];

    if (record.seq >= cutFrom) {
      return messages;
    }

    let place = 0;

    return messages.map((message) => ({
      ...message,
      content: message.content.map((block): InputBlock => {
        if (block.type !== 'image') {
          return block;
        }

        const marker = markers.find((entry) => entry.record === record.seq && entry.image === place);
        place += 1;

        return { type: 'text', text: marker?.text ?? '' };
      }),
    }));
  }

  const messages: ModelInput['messages'] = [...renderMessages(opening)];

  for (const record of later) {
    if (record.kind === 'model.message') {
      const message = record.erasable.message as AnswerMessage;
      const callCount = record.payload.calls as number;
      const results: InputMessage[] = [];

      for (let place = 0; place < callCount; place += 1) {
        const result = later.find((other) => other.payload.callKey === `${record.seq}:${place}`);

        if (result === undefined) {
          return { status: 'open_round', message: record.seq };
        }

        results.push(...renderMessages(result));
      }

      messages.push(message, ...results);
    } else if (record.payload.source === 'inbox' || record.payload.source === 'notice') {
      messages.push(...renderMessages(record));
    }
  }

  return {
    status: 'ready',
    input: {
      cacheKey: opening.payload.cacheKey as string,
      system: opening.erasable.system as string,
      tools: opening.erasable.tools as ModelInput['tools'],
      messages,
    },
  };
}

// Gives JSON text with each object's keys sorted, so equal inputs give equal bytes. It writes each
// object itself, because an object built with sorted keys still lists a key that reads as a whole
// number before every other key.
export function serializeInput(input: unknown): string {
  if (Array.isArray(input)) {
    // Array.from visits a hole as undefined, where map skips it and leaves a bare comma.
    return `[${Array.from(input, (item: unknown) => (item === undefined ? 'null' : serializeInput(item))).join(',')}]`;
  }

  if (input === null || typeof input !== 'object') {
    return JSON.stringify(input);
  }

  return `{${Object.entries(input)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `${JSON.stringify(key)}:${serializeInput(value)}`)
    .join(',')}}`;
}

// Says what a step does first, from the thread's records after the last step commit.
export function pickStepState(records: readonly LogRecord[]): StepState {
  const lastCommit = records.findLast((record) => record.kind === 'task.step_committed')?.seq ?? 0;
  const since = records.filter((record) => record.seq > lastCommit);
  const message = since.findLast((record) => record.kind === 'model.message');

  if (message !== undefined) {
    const calls: StepCall[] = Array.from({ length: message.payload.calls as number }, (_unused, place) => {
      const callKey = `${message.seq}:${place}`;
      const intent = since.find((record) => record.kind === 'tool_called' && record.payload.callKey === callKey);
      const result = since.find((record) => record.kind === 'tool_result' && record.payload.callKey === callKey);

      return { callKey, intent: intent?.seq ?? null, result: result?.seq ?? null };
    });

    return calls.some((call) => call.result === null)
      ? { kind: 'open_round', message: message.seq, calls }
      : { kind: 'needs_commit', message: message.seq };
  }

  const open = since.findLast(
    (record) =>
      record.kind === 'model.request_started' &&
      !since.some(
        (other) =>
          (other.kind === 'model.message' || other.kind === 'model.request_ended') &&
          other.payload.request === record.seq,
      ),
  );

  return { kind: 'needs_request', openRequest: open?.seq ?? null };
}
