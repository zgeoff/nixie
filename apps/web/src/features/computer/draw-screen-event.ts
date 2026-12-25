import type { ScreenEvent } from './make-screen-reader.ts';

export function drawScreenEvent(canvas: HTMLCanvasElement, event: ScreenEvent): void {
  if (event.kind === 'size') {
    canvas.width = event.width;
    canvas.height = event.height;

    return;
  }

  const context = canvas.getContext('2d');

  if (context === null) {
    return;
  }

  if (event.kind === 'pixels' && event.width > 0 && event.height > 0) {
    const image = context.createImageData(event.width, event.height);

    image.data.set(event.pixels);

    // The desktop leaves the last byte of a pixel empty, which a canvas reads as see-through.
    for (let index = 3; index < image.data.length; index += 4) {
      image.data[index] = 255;
    }

    context.putImageData(image, event.x, event.y);
  }

  if (event.kind === 'copy') {
    const size = [event.width, event.height] as const;

    context.drawImage(canvas, event.fromX, event.fromY, ...size, event.x, event.y, ...size);
  }
}
