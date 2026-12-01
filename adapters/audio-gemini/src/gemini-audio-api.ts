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

  // The most input tokens a call may carry beside the audio, which is the prompt at one token for
  // each byte, the most any text takes. The adapter refuses a longer prompt before it calls.
  promptLimitTokens: 3000,

  // What a call charges the budgets before it knows how long the answer runs, in millionths of a
  // dollar: 50 for each second of the file, and 8,250 for a full answer at 3,750 plus the longest
  // prompt at the input price. Both are upper bounds, so a call never costs more than it charged.
  secondMicros: 50,
  callMicros: 8250,
} as const;
