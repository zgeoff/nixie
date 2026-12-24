export type * from './types.ts';
export { agent } from './loop/service/agent.ts';

export type {
  AgentOptions,
  AgentService,
  AgentSurface,
  AssistantTools,
  ChosenModel,
  MessageReader,
  ModelReader,
  ModelReply,
  ModelRequestEnd,
  ModelThreads,
  ModelThreadsOptions,
  ModelTurnEnd,
  SurfaceHost,
  ToolListOptions,
} from './loop/service/types.ts';

export { actOnce } from './act-once.ts';
export { TOOL_SEARCH_NAME } from './constants.ts';
export { OWN_TOOL_NAMES } from './loop/constants.ts';
export { createModelWords } from './words/create-model-words.ts';
export type { ModelWordsOptions } from './words/create-model-words.ts';
export { renderOutsideFields } from './words/render/render-outside-fields.ts';
export { renderOutsideLine } from './words/render/render-outside-line.ts';
export { renderOutsideText } from './words/render/render-outside-text.ts';
export { buildReplacedValue } from './words/translate/build-replaced-value.ts';
export { UnwordableError } from './words/unwordable-error.ts';

export type {
  DamagedFile,
  ModelWords,
  OutsideWords,
  SchemaNode,
  ShownOutput,
  ThreadFiles,
  ThreadFileInfo,
  TranslatedInput,
  ValuePath,
  WordsPlace,
  WordsReader,
} from './words/types.ts';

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
