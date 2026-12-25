interface ScreenBytes {
  // Until the screen of 40 by 20 is ready to draw, a message at a time.
  readonly opening: readonly Uint8Array[];

  // An update that fills the screen with green.
  readonly green: Uint8Array;

  // The text "tide at 6", which somebody copied on the desktop.
  readonly copied: Uint8Array;
}

// What a VNC server sends, as RFC 6143 lays it out.
export function buildScreenBytes(): ScreenBytes {
  return {
    opening: [
      new TextEncoder().encode('RFB 003.008\n'),
      new Uint8Array([1, 1]),
      new Uint8Array(4),
      buildInit(),
    ],
    green: buildGreen(),
    copied: new Uint8Array([3, 0, 0, 0, 0, 0, 0, 9, ...new TextEncoder().encode('tide at 6')]),
  };
}

function buildInit(): Uint8Array {
  const init = new Uint8Array(24);

  init.set([0, 40, 0, 20]);

  // 32 bits a pixel, 24 of them colour, with 8 for each of red, green and blue
  init.set([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0], 4);

  return init;
}

const HEADER_BYTES = 16;

function buildGreen(): Uint8Array {
  const update = new Uint8Array(HEADER_BYTES + 40 * 20 * 4);

  update.set([0, 0, 0, 1, 0, 0, 0, 0, 0, 40, 0, 20]);

  for (let from = HEADER_BYTES; from < update.length; from += 4) {
    update.set([10, 200, 30], from);
  }

  return update;
}
