export interface HoldsTables {
  readonly kernel_holds: {
    subject_type: string;
    subject_id: string;
    reason: string;
    since_ms: number;
  };

  // What goes on while everything else is held. The last release of everything clears it.
  readonly kernel_let_through: { subject_type: string; subject_id: string };

  // Approvals given while their work was held, for when it goes on.
  readonly kernel_held_answers: {
    question_id: string;
    event_id: string;
    at_ms: number;
  };
}
