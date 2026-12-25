import type { StartViewer, ViewerEvents } from '../types.ts';

interface StubViewer {
  readonly events: ViewerEvents;
  readonly received: readonly number[][];
  readonly inputs: readonly boolean[];
  readonly pasted: readonly string[];
  readonly isStopped: () => boolean;
}

export interface StubViewers {
  readonly startViewer: StartViewer;

  // Every viewer that the page started, oldest first.
  readonly started: readonly StubViewer[];
}

// Stands in for the viewer that draws the screen, so a test says when the desktop shows.
export function buildStubViewer(): StubViewers {
  const started: StubViewer[] = [];

  return {
    started,
    startViewer: (_target, events) => {
      const received: number[][] = [];
      const inputs: boolean[] = [];
      const pasted: string[] = [];
      const state = { isStopped: false };

      started.push({ events, received, inputs, pasted, isStopped: () => state.isStopped });

      return {
        receive: (bytes) => {
          received.push([...bytes]);
        },
        setInput: (isOn) => {
          inputs.push(isOn);
        },
        paste: (text) => {
          pasted.push(text);
        },
        stop: () => {
          state.isStopped = true;
        },
      };
    },
  };
}
