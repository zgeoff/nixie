export interface NoticesTables {
  readonly kernel_notices: {
    notice_id: string;
    action_id: string;
    state: 'pending' | 'delivered' | 'dropped';
    attempts: number;
    next_attempt_at_ms: number;

    // Only the kernel's own sentence for a dropped notice; a wait's reason stays sealed in its event.
    last_reason: string | null;
    queued_event_id: string;
  };
}
