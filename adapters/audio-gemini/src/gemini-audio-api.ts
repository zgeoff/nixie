// Gemini's API for listening to audio: the base URL its calls go to, the header the key goes in,
// the model that listens, and what a call costs.
export const geminiAudioAPI = {
  url: 'https://generativelanguage.googleapis.com/v1beta',
  placement: { header: 'x-goog-api-key' },
  label: 'gemini audio',
  model: 'gemini-3.8-flash',

  // https://ai.google.dev/gemini-api/docs/pricing lists the price of the model's tokens, one price
  // for every kind of input, and https://ai.google.dev/gemini-api/docs/audio puts a second of
  // audio at 32 tokens. These are the prices from January 2027, which are the higher ones.
  inputUSDPerMillionTokens: 1.5,
  outputUSDPerMillionTokens: 7.5,
  audioTokensPerSecond: 32,

  // The most tokens an answer can run to, thinking included, which at the output price costs 3,750.
  answerLimitTokens: 500,

  // What a call charges the budgets, in millionths of a dollar, before the call knows how long the
  // answer runs: 50 for each second of the file, and 7,500 for a full answer at 3,750 plus the
  // longest question, 2,400 tokens at the input price.
  secondMicros: 50,
  callMicros: 7500,
} as const;
