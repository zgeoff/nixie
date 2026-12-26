export const TIMER_SUBJECT_TYPE = 'time.timer';
export const TIMER_KINDS = { armed: 'time.armed', cleared: 'time.cleared' } as const;

// The names that a feature gets from the distribution when it lets every wait hear a time.
export const TIME_OPERATIONS = { area: 'time', triggers: ['time.at', 'time.repeats'] } as const;

// The shortest gap between two times of a schedule, the same that a scheduled task takes.
export const MIN_GAP_MINUTES = 5;
