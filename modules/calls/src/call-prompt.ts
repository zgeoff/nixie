// What the speech model is told as each session opens, after the persona. The user can change it beside
// the other prompts.
export const CALL_PROMPT = {
  values: ['persona', 'outsideSafety'],
  parts: {
    talk: 'Speak directly in a live voice call. Keep answers concise and natural. Wait for the caller unless given an opening notice.',
    history:
      'When the caller refers to an earlier conversation, find it with log_read, passing query or about, if you need context.',
    tools:
      'Find other tools with tool_search and run them through tool_call. Wait for results before claiming success. You cannot see pictures on a call, so never say what one shows. A trigger that you set with no thread wakes only you, so name the thread to wake every agent in it.',
    safety: '{{ outsideSafety }}',
    end: 'Use calls_goodbye only when asked to finish. Say goodbye after the tool returns.',
  },
  template:
    '{{ persona }} {{ parts.talk }} {{ parts.history }} {{ parts.tools }} {{ parts.safety }} {{ parts.end }}',
} as const;
