# Asks and reads

- **Decision records:** [0012](../../decisions/0012-spending-stop.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)
- **Read with:** [the agent](agent.md), [outside access](outside-access.md)

A feature can ask a model one small question with no thread and no tools, such as for the line that
says what the assistant is doing. It can also read what a model did on a thread, without the agent
knowing which feature asks, and the assistant can read back its own earlier tool results. The agent
package owns all three, and none is built.

## Shape

```mermaid
flowchart LR
  feature[a feature's work] -->|ask| asks
  asks -->|a request with no tools| harness
  asks -->|start and end, no words| log[(event log)]
  loop[the agent's loop] -->|the transcript| log
  log -->|readCalls, readTranscript, turns| reader[a reading feature]
  loop -->|hooks| distribution
  asks -->|hooks| distribution
```

## Behaviours

| What v1 does                                                                                | v2                                                                                                                              | Test or reason                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asks a model one small question outside any conversation, in a sandbox that goes afterwards | kept                                                                                                                            | `it sends one tool-free request on a separate gateway count and returns only the text`, `it retires a sandbox that finishes registering after cancellation`                                                                                        |
| Drops that answer when it was cut off, or holds a known secret                              | kept                                                                                                                            | `it drops text from an answer that stopped with %s` for the first. None covers a known secret, so write one                                                                                                                                        |
| Cuts known secrets from the question before it is shortened                                 | kept                                                                                                                            | `it scrubs before clipping and keeps four recent calls and their results within the byte limit`                                                                                                                                                    |
| Says how many summaries failed in a row                                                     | kept                                                                                                                            | `it counts a failed compaction from 1 again on a transcript whose opening wrote a forget's rebuild notice in the same step`                                                                                                                        |
| Asks no such question once the deployment's spending limit is reached                       | dropped                                                                                                                         | You leave overall limits to the provider, as [0012](../../decisions/0012-spending-stop.md) says                                                                                                                                                    |
| Keeps a copy of each request as it leaves, when that is turned on                           | changed: a question with no thread is never copied, because nixie can't say what it quotes, and a forget couldn't find the copy | A hook. The request goes even when the copy fails                                                                                                                                                                                                  |
| Lets the assistant page and search its own thread's earlier tool results                    | kept                                                                                                                            | `it reads one page of the entries that hold every word of a search`, `it reads a 40,000-character entry whole in pages under the byte limit`, `it gives a tool result the eventID of the call it answers`, `it reads the calling run's own thread` |
| Keys link and page IDs by the transcript that read them                                     | kept                                                                                                                            | `it keys the session by the newest opening, and follows an opening the step writes later`                                                                                                                                                          |

## Contracts

### A question with no thread

```ts
const kit = defineFeature()({ name: 'working-line', uses: { asks: agent.asks.use() } });

const answer = await kit.uses.asks.ask({
  role: 'working-line',
  system: `${persona}\n\n${INSTRUCTIONS}`,
  prompt,
  maxTokens: 256,
  signal: context.signal, // the work that asks
});
// → { kind: 'answered', text: 'Sorting the seed list by colour…' } or { kind: 'none', reason: 'no-model' }
```

```ts
// The agent module.
interface Asks {
  ask: (ask: Ask) => Promise<Answered>;
}

interface Ask {
  role: string; // what you pick a model for
  system: string;
  prompt: string;
  maxTokens: number; // reasoning counts too
  signal: AbortSignal; // of the work that asks, so the ask ends with it
}

type Answered = { kind: 'answered'; text: string } | { kind: 'none'; reason: NoAnswer };

type NoAnswer =
  | 'no-model' // the role has none, it waits for you, or your rules refuse its place
  | 'failed' // no answer came, or a blank one
  | 'cut-short' // it reached maxTokens
  | 'secret' // it held a known secret
  | 'forgotten' // you forgot something while it was out
  | 'stopped'; // the signal

interface AgentOptions<Profile> {
  // …existing fields
  asks?: {
    // null: none for this role, or it waits
    readModel: (
      wired: WiredRead,
      feature: string,
      role: string,
    ) => Promise<ChosenModel<Profile> | null>;
    atOnce?: number; // 4
  };

  // The secrets module's two calls.
  scrubText: (text: string) => string;
  scanText: (text: string, options: { shapes: boolean }) => { rule: string } | null;
}
```

An ask is kept as two events, `agent.ask-started` and `agent.ask-ended`. Both hold the feature, the
role and the request ID, and the end adds the outcome, the usage and the model. Neither holds a word
of the ask.

### The assistant reads back a result

```ts
// A row of the capabilities table gives it. It reads the acting thread alone, never another one.
await act('agent.read-results', { search: 'invoice total', after: cursor });
// → { results: [{ actionID, name: 'mail_read', atMs, text: '…', isCut: true }], next: cursor | null }
await act('agent.read-results', { action: 'act_7c2m', after: cursor }); // one result, whole, in pages
```

### What other features read

The distribution hands each of these to the feature that needs it, as a port.

```ts
interface AgentService {
  // …existing fields
  healthCheck: HealthCheck; // advice, for turns that keep failing
  readCalls: (wired: WiredRead, query: CallQuery) => Promise<ThreadCalls>;
  readTranscript: (wired: WiredRead, action: ActionOrigin) => Promise<TranscriptRef | null>;
  readThreadModel: (
    wired: WiredRead,
    threadID: string,
  ) => Promise<{ provider: string; model: string } | null>; // of the newest opening. null before the first
}

type CallQuery = { threadID: string; limit: number } & ( // 200 at most
  | { actionID: string } // that one call
  | { turn: 'open' } // the newest calls of the open turn
  | { fromSeq: number; toSeq: number } // the oldest calls between two places in the log, both included
);

interface ThreadCalls {
  turn: { turnID: string; startedAtMs: number; startedSeq: number } | null; // the open turn
  calls: readonly ThreadCall[]; // oldest first
}

interface ThreadCall {
  seq: number; // its place in the log. A message's comes from the threads module's readRecord
  turnID: string;
  atMs: number;
  name: string; // the tool's name, which a forget keeps
  actionID: string | null; // null for a call that began no action
  outcome: CallOutcome | null; // null while it runs
  isPrivate: boolean;
  input: string | null; // JSON text. null when private, forgotten, expired or damaged
  result: string | null; // the words the model read. Both are whole, with known secrets cut out
}

type TranscriptRef = { id: string; openedSeq: number }; // null for an action that no model's thread asked for
```

```ts
// Your own client alone holds it. It reads no words. failedSummaries: how many failed in a row by
// that turn. compaction: the turn opened with a summary
'agent.turns': { threadID, sinceMs }
// → [{ turnID, startedAtMs, endedAtMs, outcome: 'finished', replyID: 'msg_b7k2',
//      tools: [{ name: 'notebook_write', outcome: 'done', actionID }],
//      context: { tokens: 61200, window: 200000 }, failedSummaries: 0,
//      compaction: { cause: 'threshold', tokensBefore: 161000, tokensAfter: 24000 }, givenMarks: ['memory:k3f9@4'] }]
```

### Hooks for the distribution

```ts
interface AgentOptions<Profile> {
  // …existing fields. The first two run in the transaction that records what they tell of
  onRequestPriced?: (wired: WiredTx, end: PricedRequest) => Promise<void>;
  onTranscriptOpened?: (wired: WiredTx, opened: OpenedTranscript) => Promise<void>;
  onRequestSent?: (sent: SentCopy) => Promise<void>; // before the bytes leave
}

interface PricedRequest extends Omit<RequestEnded, 'turnID' | 'purpose' | 'scopeID'> {
  feature: string;
  purpose: 'turn' | 'compaction' | 'ask';
  threadID: string | null; // null for an ask
  turnID: string | null;
  run: SubjectRef | null;
  provider: string; // ChosenModel.provider
  model: string;
  error: FailureKind | null; // null when it answered or was cut. 'auth': the provider refused
}

interface ModelUsage {
  // …existing fields
  cacheWriteHourTokens?: number; // of cacheWriteTokens, those kept for an hour. Left out in an older store
}

interface OpenedTranscript {
  feature: string;
  threadID: string;
  opened: TranscriptRef | null; // null once the thread's transcript was erased
  endedID: string | null; // the transcript it replaces
}

interface SentCopy {
  feature: string;
  threadID: string; // a forget of the thread's words removes the copy too
  requestID: string;
  url: string;
  body: Uint8Array;
  sources: readonly SubjectRef[]; // what the body quotes. A kept copy names each under copies
}

interface ModelThreadsOptions<S extends Scope> {
  // …existing fields. The words that ask for a summary. Left out, the agent's own
  renderCompaction?: (
    tx: ReadTx<S>,
    threadID: string,
    summary: { words: number },
  ) => Promise<string>;
}
```

## When something interrupts

|           | Forget                                                                            | Pause                       | Crash or restart                                        | Silence                                              | The same again                   |
| --------- | --------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------- | ---------------------------------------------------- | -------------------------------- |
| An ask    | Any forget ends it with `forgotten`                                               | Follows the work that asked | The start is ended as interrupted, and its sandbox goes | It ends as `failed` 60 seconds after its place comes | Each ask is a request of its own |
| The reads | Names, times and outcomes stay. Words read as null, and a search never finds them | They read on                | They show the cut turn as open until a step ends it     | Not reached                                          | Read again freely                |

**An older store.** A call with no `actionID` in clear reads it from its reference. A store with no
ask events has no asks to end.

## Constraints

### Asks

- An ask holds no tools, opens no transcript and is never retried.
- The system text and the prompt lose every known secret before they leave. A caller that shortens
  other text for a prompt cuts known secrets out of it first, with the distribution's `scrubText`.
- An answer in which `scanText` finds a known secret, with `shapes: false`, is dropped whole.
- An answer that hit `maxTokens`, or is blank, is `cut-short` or `failed`, and its words are
  dropped.
- Its sandbox has a key of its own and is removed in the transaction that records the end.
- As the service starts, it ends each open ask as interrupted and removes its sandbox.
- Every ask that left counts its usage, also when its answer was dropped.
- It counts toward no thread's or task's limit.
- At most 4 run at once, and the rest wait in order. The 60 seconds start when an ask's place comes.
  The caller's signal covers the wait before.
- An answer is given only when `readLastForgetSeq` reads the same at the start and at the end.
- The agent opens the network for each ask, as the work `models.ask` with the model's `reaches`, so
  the rules judge the place and the asking worker declares none.
- A feature never asks inside a transaction, because the store would wait for the model.

### Reads and hooks

- `agent.turns` returns turns that ended, or are still open, after `sinceMs`, oldest first, and the
  newest 200 at most. It opens no payload. `endedAtMs`, `outcome` and `replyID` are null while a
  turn is open, and `context` is null when the provider reported none.
- `agent.read-results` sits on the same read as `readCalls`. It gives 2,000 characters of each
  result in a list, leaves private and forgotten ones out of a search, and reads past a compaction.
- `readCalls` answers for any thread that a model runs, a task's too, and after a compaction or a
  fresh start.
- `readCalls` cuts known secrets out of `input` and `result` before it returns them, and before
  anything shortens them. A clip could otherwise split a secret into a half that nothing recognises.
  `agent.read-results` does the same before it cuts a result into pages.
- `turn.startedSeq` compares with `readLastForgetSeq`, so a reader knows, after a restart too,
  whether a forget came in this turn.
- `compaction` is null when the turn opened with no summary. Its two counts are null when the
  provider reported none, and it is null for a summary of an older store.
- A thread whose transcript was erased has no calls and no turns.
- `readTranscript` takes the last thread in the action's cause. Its ID changes with every opening.
- `onRequestPriced` hears each request once, a compaction, a failure and an ask too. It gives no
  verdict: the feature's own hook does.
- A throw in `onRequestPriced` or `onTranscriptOpened` undoes the hook's own writes, is logged, and
  never undoes the record.
- A throw in `onRequestSent` is logged, and the request still leaves. It never hears an ask.

## Shared contracts

| Contract                                                            | Owner           | Who else must keep to it                     |
| ------------------------------------------------------------------- | --------------- | -------------------------------------------- |
| `Asks`, `readCalls`, `readTranscript`, `readThreadModel`, the hooks | agent           | each feature that uses one, the distribution |
| `RecordedMessage.seq`                                               | threads         | agent                                        |
| `openNetwork`                                                       | the kernel      | agent                                        |
| `ChosenModel` for a role                                            | model providers | agent                                        |
| `scrubText`, `scanText`                                             | secrets         | agent                                        |

## What each need got

| Need                                                            | Answer                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| A small question with no thread                                 | Provided as `ask`, with a role, and with the reason for no answer                                             |
| Turns that a page can read after a reload                       | Provided as `agent.turns`, with the count of failed summaries                                                 |
| A thread's calls between two events, and those of the open turn | Provided differently: by place in the log, so an edge can be a message or a call                              |
| The model behind a thread, a task's too                         | Provided as `readThreadModel`                                                                                 |
| One transcript's ID, for links that last as long                | Provided as `readTranscript`. It is null when no model's thread asked, and the caller then keys by the action |
| Hearing that a transcript ended                                 | Provided as `onTranscriptOpened`                                                                              |
| One place that hears what every request cost                    | Provided as `onRequestPriced`, with why a request failed                                                      |
| A copy of each request as it left                               | Provided as `onRequestSent`, and never for an ask                                                             |
| Whether a thread waits for your answer                          | Refused here. The kernel's open questions say so                                                              |

## Decisions

- **No overall spending meter.** [0012](../../decisions/0012-spending-stop.md)

## Designer's calls and assumptions

- **Any forget ends an ask.** Tracing what a prompt quotes would need every caller to list it, and
  asking again is cheap.
- **Calls are found by their place in the log.** Message IDs as edges would leave out a stretch that
  starts at a tool result.

## Accepted risks

- **A crash in the middle of an ask can cost twice.** The spending page shows both.

## Builder decides

- The index that keeps `agent.turns` fast on a long thread.
- How the open asks are found as the service starts.
- How the agent hears of a forget. A worker of its own with `wakesOn: { forgets: true }` would do,
  and it goes on in a pause.

## Open questions

None.

## Out of scope

- What each question says, and when a feature asks it.
- Where request copies are kept, and for how long, which model providers owns.

## Build order

1. `readCalls`, then `agent.read-results` over it.
2. `agent.turns`, `readTranscript` and `readThreadModel`.
3. The hooks, with the reason a request failed, beside model providers.
4. Asks, once the kernel has `openNetwork` and `readLastForgetSeq`, and secrets has `scanText`.

First tests: a forget in the last instant of an ask gives `forgotten`; a search finds a result from
before a compaction; a throw in a pricing hook keeps the record.

## Done when

- [ ] An ask that is cut short, blank, secret, forgotten, refused or silent gives its reason and no
      words.
- [ ] A secret that sits across the place where a caller shortens a call reaches no model, whole or
      in part.
- [ ] A crash in the middle leaves no open ask and no sandbox after the next start.
- [ ] Every request, an ask and a summary too, reaches the pricing hook once, with why it failed.
- [ ] No kept copy outlives a forget of what it quotes.
- [ ] A thread's assistant can't read another thread's results.
- [ ] Each v1 test named under Behaviours passes on v2.
