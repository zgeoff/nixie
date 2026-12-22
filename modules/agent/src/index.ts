export type * from './types.ts';
export { agent } from './loop/service/agent.ts';

export type {
  AgentOptions,
  AgentService,
  AgentSurface,
  ChosenModel,
  MessageReader,
  ModelReply,
  ModelRequestEnd,
  ModelThreads,
  ModelThreadsOptions,
  ModelTurnEnd,
  SurfaceHost,
} from './loop/service/types.ts';

export type { Outage } from './loop/turn/types.ts';
export { formatClockText } from './loop/time/format-clock-text.ts';
export { formatMessageTime } from './loop/time/format-message-time.ts';

export type {
  InterruptInput,
  Interrupted,
  LoopOperations,
  LoopScope,
  LoopModel,
  LoopUpdate,
  ModelRetry,
  ModelWait,
  TranscriptEntry,
  TranscriptInput,
  WriteUpdate,
} from './loop/types.ts';
