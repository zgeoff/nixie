import { toSentenceStart } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import type { ConversationInbox } from './types.ts';

// What the prompt says of the work: who reads it, where the result goes and how it ends. Empty for
// an ordinary chat, whose prompt the distribution writes.
export function renderWorkFacts(inbox: ConversationInbox, ownerName: string): string {
  const parts = [
    inbox.isBlind ? renderBlind() : '',
    inbox.kind === 'check' ? renderCheck(inbox, ownerName) : '',
    inbox.isFollowUp ? 'The check has finished. Your replies stay in this thread.' : '',
  ];

  return parts.filter((part) => part !== '').join('\n\n');
}

function renderBlind(): string {
  return 'Shared memory and persona are off.\n\nReview only the question and material supplied here. If a fact is missing, say which fact you need.';
}

function renderCheck(inbox: ConversationInbox, ownerName: string): string {
  const owner = toSentenceStart(ownerName);

  const opening = inbox.isBlind
    ? 'Your first message contains the brief.'
    : `${owner} can open this thread and see your replies, including text before a tool call. ${owner} can also write here while you work.\n\nYour first message contains the brief.`;

  return [
    opening,
    renderDelivery(inbox, ownerName),
    'If you need an approval, end this turn. Work resumes when the answer or a new message arrives. Only approval authorizes the action. When nothing remains pending, the work finishes.',
    renderSilence(inbox),
  ].join(' ');
}

// Blind work names no chat, so nothing of the one that asked shows in it.
function renderDelivery(inbox: ConversationInbox, ownerName: string): string {
  if (inbox.report !== null) {
    const where = inbox.isBlind ? '' : ` in ${nameChat(inbox.report.subject)}`;

    return `${toSentenceStart(ownerName)} alone receives your final reply${where}. No agent is woken there.`;
  }

  const back = inbox.returnTo;

  if (back === null) {
    return 'Your reply stays here.';
  }

  const caller = inbox.isBlind ? 'the caller' : nameChat(back.subject);

  return back.wake
    ? `Your final reply goes back to ${caller} and wakes you there.`
    : `Your final reply waits in ${caller} until you next read it.`;
}

function nameChat(threadID: string): string {
  return threadID === CONVERSATION_THREAD_ID ? 'your chat' : `thread ${threadID}`;
}

function renderSilence(inbox: ConversationInbox): string {
  const lead = 'Call turn_end_silently last to finish without more text.';

  if (inbox.report !== null) {
    return `${lead} A silent finish posts no report.`;
  }

  return inbox.returnTo === null ? lead : `${lead} A silent finish returns only your status.`;
}
