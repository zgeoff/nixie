export interface NoticesTables {
  readonly kernel_notices: {
    notice_id: string;
    action_id: string;
    state: 'pending' | 'delivered' | 'dropped';
    attempts: number;
    next_attempt_at_ms: number;
  };
}
