// A type of entry that a log read can include: the owner's messages, the assistant's replies, tool
// results with action outcomes, or task messages.
export type LogInclude = 'owner' | 'assistant' | 'tools' | 'tasks' | 'calls';
