import { buildContextKey } from './build-context-key';
import { buildKeptResponses } from './build-kept-responses';
import { findResponseKey } from './find-response-key';
import type {
  CallPlace,
  ContextSpec,
  GuestTurnPlace,
  KeptResponse,
  PlacedCall,
  ReadCallPlace,
  ToolUseNote,
} from './types';

// The places of the calls under one token. It keeps the tool uses of the newest responses in
// memory, and nothing else.
export interface CallPlaces {
  readonly openGuestTurn: () => GuestTurnPlace;
  readonly readCallPlace: ReadCallPlace;

  // the token stopped: each call that waits for its response gets none
  readonly close: () => void;
}

type Waiter = (responseKey: string) => void;

interface PlacesState {
  turnKey: string;
  resets: number;
  responses: readonly KeptResponse[];
  readonly waiters: Map<string, Set<Waiter>>;

  // ends each wait with no response key
  readonly timeOuts: Set<() => void>;

  isClosed: boolean;
}

export function createCallPlaces(spec: ContextSpec): CallPlaces {
  const state: PlacesState = {
    turnKey: crypto.randomUUID(),
    resets: 0,
    responses: [],
    waiters: new Map(),
    timeOuts: new Set(),
    isClosed: false,
  };

  return {
    openGuestTurn: () => openTurn(state),
    readCallPlace: (call, waitMs) => readPlace(spec, state, call, waitMs),
    close: () => {
      state.isClosed = true;

      // no guest turn, opened before the stop or after it, takes another tool use
      state.turnKey = crypto.randomUUID();
      state.responses = [];

      endWaits(state);
    },
  };
}

// The host makes each guest turn's key, so a response key never repeats across turns or restarts.
// A call still waiting from an earlier turn gets no response key, because a tool use of the new
// turn may reuse its ID.
function openTurn(state: PlacesState): GuestTurnPlace {
  const turnKey = crypto.randomUUID();

  endWaits(state);

  state.turnKey = turnKey;
  state.responses = [];

  const isCurrent = () => !state.isClosed && state.turnKey === turnKey;

  return {
    noteToolUse: (use) => {
      if (isCurrent()) {
        noteUse(state, use);
      }
    },
    noteContextReset: () => {
      if (isCurrent()) {
        state.resets += 1;
      }
    },
  };
}

function endWaits(state: PlacesState): void {
  for (const timeOut of state.timeOuts) {
    timeOut();
  }
}

function noteUse(state: PlacesState, use: ToolUseNote): void {
  const responseKey = `${state.turnKey}:${use.responseID}`;

  state.responses = buildKeptResponses(state.responses, responseKey, use.toolUseID);

  for (const waiter of state.waiters.get(use.toolUseID) ?? []) {
    waiter(responseKey);
  }
}

function readPlace(
  spec: ContextSpec,
  state: PlacesState,
  call: PlacedCall,
  waitMs: number,
): Promise<CallPlace> {
  const contextKey = buildContextKey(spec, state);

  if (call.toolUseID === null) {
    return Promise.resolve({ contextKey, response: null });
  }

  const known = findResponseKey(state.responses, call.toolUseID);

  // a stopped token learns no more tool uses, so a call it has not placed waits for nothing
  if (known !== null || state.isClosed) {
    return Promise.resolve({ contextKey, response: known });
  }

  return waitForResponse(state, call.toolUseID, waitMs).then((response) => ({
    contextKey,
    response,
  }));
}

// The guest's frame and the MCP call travel apart, so a call can reach the endpoint before the
// frame that names its response.
function waitForResponse(
  state: PlacesState,
  toolUseID: string,
  waitMs: number,
): Promise<string | null> {
  const settled = Promise.withResolvers<string | null>();
  const waiters = state.waiters.get(toolUseID) ?? new Set<Waiter>();

  state.waiters.set(toolUseID, waiters);

  const end = (responseKey: string | null) => {
    clearTimeout(timer);

    waiters.delete(waiter);

    if (waiters.size === 0 && state.waiters.get(toolUseID) === waiters) {
      state.waiters.delete(toolUseID);
    }

    state.timeOuts.delete(timeOut);
    settled.resolve(responseKey);
  };

  // a busy event loop can run the timer late, so a frame that arrives past the wait finds none
  const deadlineMs = performance.now() + waitMs;

  const waiter: Waiter = (responseKey) => {
    const inTime = performance.now() > deadlineMs ? null : responseKey;

    end(inTime);
  };

  const timeOut = () => {
    end(null);
  };

  const timer = setTimeout(timeOut, waitMs);

  waiters.add(waiter);
  state.timeOuts.add(timeOut);

  return settled.promise;
}
