// The subject type of a thread, in its transcript's events and in a cause. The agent service owns it.
export const AGENT_THREAD_TYPE = 'agent.thread';

// The subject type of one tool use of an answer, which ties the input the thread keeps to its action.
export const AGENT_TOOL_USE_TYPE = 'agent.tool-use';

// The agent service's key, which names its tables, events and operations.
export const AGENT_SERVICE = 'agent';

// The tool that finds and loads the others. A surface that lets a model load tools gives it this name.
export const TOOL_SEARCH_NAME = 'tool_search';
