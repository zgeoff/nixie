const POLL_MS = 50;

// Calls onFrame once, when the canvas inside the element shows a picture. It returns what stops the
// wait.
export function waitForFrame(target: HTMLElement, onFrame: () => void): () => void {
  const timer = setInterval(() => {
    if (isFrameDrawn(target)) {
      clearInterval(timer);
      onFrame();
    }
  }, POLL_MS);

  return () => {
    clearInterval(timer);
  };
}

// noVNC says that it connected before any picture, and clears its canvas to see-through. A drawn
// picture has no see-through point, so a few points of the canvas tell.
const SAMPLE_POINTS = [
  [0.5, 0.5],
  [0.1, 0.1],
  [0.9, 0.1],
  [0.1, 0.9],
  [0.9, 0.9],
] as const;

function isFrameDrawn(target: HTMLElement): boolean {
  const canvas = target.querySelector('canvas');
  const context = canvas?.getContext('2d') ?? null;

  if (canvas === null || context === null || canvas.width === 0 || canvas.height === 0) {
    return false;
  }

  return SAMPLE_POINTS.some(([across, down]) => {
    const x = Math.floor(canvas.width * across);
    const y = Math.floor(canvas.height * down);

    return (context.getImageData(x, y, 1, 1).data[3] ?? 0) > 0;
  });
}
