import type { Writer } from '../types';
import { recordsEvent } from './records-event';

// Wakes each record subscriber for a change that no record write makes, such as a hold on the
// desktop that ends after its end record failed to write.
export function publishRecordWake(writer: Pick<Writer, 'commits'>): void {
  writer.commits.dispatchEvent(new Event(recordsEvent));
}
