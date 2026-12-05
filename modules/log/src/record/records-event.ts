// Dispatched after a commit that wrote at least one record, so a record subscriber wakes without
// reading the head of the log.
export const recordsEvent = 'records';
