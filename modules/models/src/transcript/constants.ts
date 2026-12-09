// The 4 transcript kinds that hold erasable fields. model.request_started holds none.
export const transcriptKeyKinds = [
  'model.transcript_opened',
  'model.input_added',
  'model.message',
  'model.request_ended',
] as const;
