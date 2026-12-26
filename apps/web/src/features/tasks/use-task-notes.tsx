import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { useSentMessages } from './use-sent-messages.tsx';
import { useTaskNotices } from './use-task-notices.tsx';

// What the tasks add to the timeline of a thread: what nixie changed about them, then the messages it
// sent them. Each part draws the notes that are its own.
export function useTaskNotes(threadID: string, sinceMs: number | null): TimelineNotes {
  const notices = useTaskNotices(threadID);
  const sent = useSentMessages(threadID, sinceMs);
  const parts = [notices, sent];

  return {
    notes: parts.flatMap((part) => part.notes),
    isFailed: parts.some((part) => part.isFailed),
    retry: () => {
      for (const part of parts.filter((one) => one.isFailed)) {
        part.retry();
      }
    },
    render: (notes: readonly TimelineNote[]) => (
      <>
        {notices.render(notes)}
        {sent.render(notes)}
      </>
    ),
  };
}
