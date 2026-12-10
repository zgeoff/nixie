import type { FrameInput, JSONObject, LoopTurnProfile, ModelAnswer } from '@heynixie/wire/loop';

// One adapter sends one model input to one kind of model API, and answers with the model's message
// or the failure. `output` is the frame's JSON Schema for the answer's text, set only for a check.
export interface ModelAdapter {
  readonly request: (
    input: FrameInput,
    profile: LoopTurnProfile,
    signal: AbortSignal,
    output?: JSONObject,
  ) => Promise<ModelAnswer>;
}

export type PickModelAdapter = (profile: LoopTurnProfile) => ModelAdapter;
