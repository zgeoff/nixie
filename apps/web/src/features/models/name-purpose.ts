import { match } from 'ts-pattern';

export function namePurpose(id: string): string {
  return match(id)
    .with('call-summary', () => 'Call summaries')
    .with('activity', () => 'Activity lines')
    .with('live-speech', () => 'Live speech')
    .with('conversation', () => 'Conversation')
    .with('pictures', () => 'Pictures')
    .with('recordings', () => 'Recordings')
    .otherwise(() => id);
}
