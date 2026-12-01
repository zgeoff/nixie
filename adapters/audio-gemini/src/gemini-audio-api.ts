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

  // The most tokens an answer can run to, so a call costs no more than the 4,000 below pays for at
  // the output price.
  answerLimitTokens: 500,

  // What a call charges the budgets, in millionths of a dollar: 50 for each second of the file,
  // which is 32 tokens at the input price with room to spare, and 4,000 for the question and the
  // answer, which the budgets count before the call knows how long the answer runs.
  secondMicros: 50,
  callMicros: 4000,
} as const;
