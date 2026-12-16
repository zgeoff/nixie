import { handoffRecordTopics } from '@heynixie/handoff/runtime';

// The topic maps of every record kind the headless host writes, which it registers with the log
// when it starts.
export const headlessRecordTopicMaps = [handoffRecordTopics] as const;
