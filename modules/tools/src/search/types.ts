// A deferred tool of a transcript, with the text a search matches.
export interface SearchableTool {
  // the name the model reads, which a search's result loads
  readonly name: string;
  readonly description: string;
  readonly argumentNames: readonly string[];

  // the words of the tool's group or of its server's description, or null for none
  readonly hint: string | null;
}

// What a loop step's call knows of its transcript's tool search, each by the name the model reads.
export interface StepToolSearch {
  // each tool the transcript's opening holds, the only tools a call of the transcript may name
  readonly listed: readonly string[];

  // each tool the transcript's opening defers
  readonly deferred: readonly string[];

  // each of those that a result before the call's message loaded
  readonly loaded: readonly string[];
}
