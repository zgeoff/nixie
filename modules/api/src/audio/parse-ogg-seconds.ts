const oggTag = 'OggS';

// The length of an Ogg file with a Vorbis or an Opus stream: the granule position of its last
// page over the stream's sample rate, less the pre-skip of an Opus stream.
export function parseOggSeconds(bytes: Uint8Array): number | null {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (buffer.length < 64 || buffer.toString('latin1', 0, 4) !== oggTag) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const head = parseStreamHead(buffer, view);
  const pages = collectPages(buffer, view);

  // A file of several streams, such as a chain of 2 files, has no one length to price.
  if (head === null || pages === null || pages.startCount !== 1 || pages.lastGranule === null) {
    return null;
  }

  return Math.max(pages.lastGranule - head.preSkip, 0) / head.sampleRate;
}

interface StreamHead {
  readonly sampleRate: number;
  readonly preSkip: number;
}

const opusRate = 48_000;

function parseStreamHead(buffer: Buffer, view: DataView): StreamHead | null {
  const packet = 27 + view.getUint8(26);

  if (
    buffer.toString('latin1', packet, packet + 8) === 'OpusHead' &&
    packet + 12 <= buffer.length
  ) {
    return { sampleRate: opusRate, preSkip: view.getUint16(packet + 10, true) };
  }

  if (
    buffer.toString('latin1', packet, packet + 7) === '\u0001vorbis' &&
    packet + 16 <= buffer.length
  ) {
    const sampleRate = view.getUint32(packet + 12, true);

    return sampleRate === 0 ? null : { sampleRate, preSkip: 0 };
  }

  return null;
}

interface Pages {
  readonly startCount: number;
  readonly lastGranule: number | null;
}

const beginsStream = 0x02;

// Walks the pages from the first to the last. A page whose granule position is -1 finished no
// packet, so the last granule is the last one that is not.
function collectPages(buffer: Buffer, view: DataView): Pages | null {
  let at = 0;
  let startCount = 0;
  let lastGranule: number | null = null;

  while (at < buffer.length) {
    if (at + 27 > buffer.length || buffer.toString('latin1', at, at + 4) !== oggTag) {
      return null;
    }

    const segments = view.getUint8(at + 26);
    const headerSize = 27 + segments;

    if (at + headerSize > buffer.length) {
      return null;
    }

    if ((view.getUint8(at + 5) & beginsStream) !== 0) {
      startCount += 1;
    }

    const granule = view.getBigInt64(at + 6, true);

    if (granule >= 0n) {
      lastGranule = Number(granule);
    }

    let payloadSize = 0;

    for (let segment = 0; segment < segments; segment += 1) {
      payloadSize += view.getUint8(at + 27 + segment);
    }

    at += headerSize + payloadSize;
  }

  return { startCount, lastGranule };
}
