interface ThreadRecord {
  readonly kind: string;
  readonly sequence: number;
  readonly payload: Readonly<Record<string, unknown>>;
}

interface QueuedAction {
  readonly actionID: string;
}

export interface LoopCallFacts {
  readonly callKey: string;
  readonly tool: string;

  // the outcome of each tool_result joined to the call through its call ID, in order
  readonly outcomes: readonly string[];

  // the tool input records whose call key is the call's and whose result is one of those results
  readonly inputs: number;

  // the place, among the actions passed in, of each action that one of those results names, or
  // null for a result that names none or one that is not there
  readonly actions: readonly (number | null)[];
}

export interface LoopFacts {
  readonly calls: readonly LoopCallFacts[];

  // results whose call ID no tool_called holds, tool inputs that join no call's result, and results
  // that name an action the actions passed in lack
  readonly strayResults: number;
  readonly strayInputs: number;
  readonly missingActions: number;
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
// Pass only the thread's records, and only the actions the action queue holds for that thread, in
// the order the queue took them.
export function collectLoopFacts(
  records: readonly ThreadRecord[],
  actions: readonly QueuedAction[],
): LoopFacts {
  const called = records.filter((record) => record.kind === 'tool_called');

  const callIDs = new Set(called.map((record) => record.payload['callID']));

  const results = records.filter((record) => record.kind === 'tool_result');
  const queued = actions.map((action) => action.actionID);

  const inputs = records.filter(
    (record) => record.kind === 'model.input_added' && record.payload['source'] === 'tool',
  );

  const joined = called.map((record) => {
    const own = results.filter((result) => result.payload['callID'] === record.payload['callID']);
    const callKey = String(record.payload['callKey']);

    const ownInputs = inputs.filter(
      (input) =>
        String(input.payload['callKey']) === callKey &&
        own.some((result) => result.sequence === input.payload['result']),
    );

    return { record, own, callKey, ownInputs };
  });

  const joinedInputs = new Set(joined.flatMap((call) => call.ownInputs));

  const namedActions = results
    .map((result) => result.payload['actionID'])
    .filter((actionID) => typeof actionID === 'string');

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
    calls: joined.map((call) => ({
      callKey: call.callKey,
      tool: String(call.record.payload['tool']),
      outcomes: call.own.map((result) => String(result.payload['outcome'])),
      inputs: call.ownInputs.length,
      actions: call.own.map((result) => pickActionPlace(queued, result.payload['actionID'])),
    })),
    strayResults: results.filter((result) => !callIDs.has(result.payload['callID'])).length,
    strayInputs: inputs.filter((input) => !joinedInputs.has(input)).length,
    missingActions: namedActions.filter((actionID) => !queued.includes(actionID)).length,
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

function pickActionPlace(queued: readonly string[], actionID: unknown): number | null {
  const place = typeof actionID === 'string' ? queued.indexOf(actionID) : -1;

  return place === -1 ? null : place;
}
