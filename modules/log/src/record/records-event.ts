// Dispatched after a commit that wrote at least one record, so a record subscriber wakes without
// reading the head of the log, and for a change outside the log that can make a subscriber's work
// ready.
export const recordsEvent = 'records';
