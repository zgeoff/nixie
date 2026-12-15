// The most characters of a tool's result as JSON that the conversation takes. A result this size
// would take a large share of any configured model window, so a longer one is refused and the model
// asks for less.
export const resultCeilingChars = 200_000;
