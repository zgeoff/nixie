import type { FrameAnswer } from '@heynixie/http-surface';
import type { Clock } from '@heynixie/kernel';
import type { Scene } from '@heynixie/screen-page';
import type { DrawSandboxes } from './create-draw-sandboxes.ts';

// The page that draws a screen with the live screen's own components, as the web build makes it.
export interface DrawingPage {
  readonly script: string;
  readonly styles: string;
}

export interface DrawingOptions {
  // the image of the sandbox that draws
  readonly image: string;
  readonly clock: Clock;

  // Null in a nixie that serves no web client.
  readonly readPage: () => Promise<DrawingPage | null>;
}

export interface DrawingParts extends Omit<DrawingOptions, 'image'> {
  readonly sandboxes: DrawSandboxes;
}

export interface DrawSize {
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly theme: 'light' | 'dark';
  readonly zone: string;
}

// One file that the drawn page may load, by its plain path below that of a screen's pages and pictures.
export interface SceneFile {
  readonly path: string;
  readonly answer: FrameAnswer;
}

export interface SceneToDraw {
  readonly scene: Scene;
  readonly files: readonly SceneFile[];
  readonly size: DrawSize;
}
