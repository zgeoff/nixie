interface ThreadRecord {
  readonly kind: string;
  readonly sequence: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface LoopCallFacts {
  readonly callKey: string;
  readonly tool: string;

  // the tool_result records joined to the call through its call ID, and its tool input records
  readonly results: number;
  readonly inputs: number;

  // set when a result names a queued action
  readonly hasAction: boolean;
}

export interface LoopFacts {
  readonly calls: readonly LoopCallFacts[];

  // results whose call ID no tool_called holds, and tool inputs whose call key none holds
  readonly strayResults: number;
  readonly strayInputs: number;
  readonly requests: number;

  // the requests whose input hash an earlier request of the thread holds
  readonly repeatedRequests: number;
  readonly messages: number;

  // each model.request_ended as its outcome, its error after a colon when it holds one, and
  // `estimated` after a space when its usage is an estimate
  readonly requestEnds: readonly string[];
  readonly turnEnds: readonly string[];
  readonly keptReplies: number;
  readonly voidedKeptReplies: number;
}

// What the loop step left on one thread, for a crash test to compare with what the design says.
// Pass only the thread's records.
export function collectLoopFacts(records: readonly ThreadRecord[]): LoopFacts {
  const called = records.filter((record) => record.kind === 'tool_called');

  const callKeys = new Set(called.map((record) => String(record.payload['callKey'])));
  const callIDs = new Set(called.map((record) => record.payload['callID']));

  const results = records.filter((record) => record.kind === 'tool_result');

  const inputKeys = records
    .filter((record) => record.kind === 'model.input_added' && record.payload['source'] === 'tool')
    .map((record) => String(record.payload['callKey']));

  const hashes = records
    .filter((record) => record.kind === 'model.request_started')
    .map((record) => record.payload['inputHash']);

  const kept = records.filter(
    (record) => record.kind === 'model.reply' && record.payload['isKept'] === true,
  );

  const voided = new Set(
    records
      .filter((record) => record.kind === 'model.reply_voided')
      .map((record) => record.payload['replySequence']),
  );

  return {
    calls: called.map((record) => {
      const own = results.filter((result) => result.payload['callID'] === record.payload['callID']);
      const callKey = String(record.payload['callKey']);

      return {
        callKey,
        tool: String(record.payload['tool']),
        results: own.length,
        inputs: inputKeys.filter((key) => key === callKey).length,
        hasAction: own.some((result) => typeof result.payload['actionID'] === 'string'),
      };
    }),
    strayResults: results.filter((result) => !callIDs.has(result.payload['callID'])).length,
    strayInputs: inputKeys.filter((key) => !callKeys.has(key)).length,
    requests: hashes.length,
    repeatedRequests: hashes.filter((hash, place) => hashes.indexOf(hash) < place).length,
    messages: records.filter((record) => record.kind === 'model.message').length,
    requestEnds: records
      .filter((record) => record.kind === 'model.request_ended')
      .map((record) => {
        const error = record.payload['error'];
        const outcome = String(record.payload['outcome']);
        const named = typeof error === 'string' ? `${outcome}:${error}` : outcome;

        return record.payload['isEstimated'] === true ? `${named} estimated` : named;
      }),
    turnEnds: records
      .filter((record) => record.kind === 'model.turn_ended')
      .map((record) => String(record.payload['outcome'])),
    keptReplies: kept.length,
    voidedKeptReplies: kept.filter((record) => voided.has(record.sequence)).length,
  };
}
