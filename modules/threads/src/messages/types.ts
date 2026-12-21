import type { SubjectRef } from '@heynixie/kernel';

// A part of the user's text that they pasted or dropped in, and so aren't their own words. Offsets
// count UTF-16 code units, as a JavaScript string's length does.
export interface PastedSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'pasted' | 'dropped';
}

export interface Text {
  readonly text: string;
  readonly pasted?: readonly PastedSpan[];

  // The name of the device the user wrote from, as it was then.
  readonly session?: string;

  // The zone their device was in, such as Asia/Tokyo, which the time they sent it shows in.
  readonly zone?: string;
}

// What a thread said, and the sender's own copies of it: forgetting one erases both.
export interface Said {
  readonly text: string;
  readonly copies?: readonly SubjectRef[];
}
