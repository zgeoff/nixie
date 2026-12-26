// The length of an MPEG audio layer III file. A Xing or VBRI header gives the frame count; a file
// with neither counts as constant bitrate, which is how a plain MP3 is encoded.
export function parseMP3Seconds(bytes: Uint8Array, start: number): number | null {
  const first = findFirstFrame(bytes, start);

  if (first === null) {
    return null;
  }

  const frames = findFrameCount(bytes, first.at, first.header);

  if (frames !== null) {
    return (frames * first.header.samples) / first.header.sampleRate;
  }

  return ((bytes.length - first.at) * 8) / (first.header.bitrate * 1000);
}

interface FrameHeader {
  readonly bitrate: number;
  readonly sampleRate: number;
  readonly samples: number;
  readonly frameBytes: number;
  readonly isMono: boolean;
  readonly isMPEG1: boolean;
}

interface FoundFrame {
  readonly at: number;
  readonly header: FrameHeader;
}

// A header counts only when the next frame, one frame length on, starts with a sync word too.
function findFirstFrame(bytes: Uint8Array, start: number): FoundFrame | null {
  const end = Math.min(bytes.length - 4, start + 65_536);

  for (let at = start; at < end; at += 1) {
    const header = parseFrameHeader(bytes, at);

    if (header !== null && isSync(bytes, at + header.frameBytes)) {
      return { at, header };
    }
  }

  return null;
}

const MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

const SAMPLE_RATES = {
  3: [44_100, 48_000, 32_000],
  2: [22_050, 24_000, 16_000],
  0: [11_025, 12_000, 8000],
};

function parseFrameHeader(bytes: Uint8Array, at: number): FrameHeader | null {
  const second = bytes[at + 1] ?? 0;
  const third = bytes[at + 2] ?? 0;
  const fourth = bytes[at + 3] ?? 0;

  if (bytes[at] !== 0xff || (second & 0xe0) !== 0xe0) {
    return null;
  }

  const version = (second >> 3) & 3;
  const layer = (second >> 1) & 3;
  const bitrateIndex = third >> 4;
  const rateIndex = (third >> 2) & 3;

  // layer III is 01; version 01 is reserved, and so are bitrate index 0 (free), 15 and rate index 3
  if (
    layer !== 1 ||
    version === 1 ||
    bitrateIndex === 0 ||
    bitrateIndex === 15 ||
    rateIndex === 3
  ) {
    return null;
  }

  const isMPEG1 = version === 3;
  const bitrate = (isMPEG1 ? MPEG1_BITRATES : MPEG2_BITRATES)[bitrateIndex];
  const sampleRate = SAMPLE_RATES[pickRateTable(version)][rateIndex];

  if (bitrate === undefined || sampleRate === undefined) {
    return null;
  }

  const samples = isMPEG1 ? 1152 : 576;
  const padding = (third >> 1) & 1;

  return {
    bitrate,
    sampleRate,
    samples,
    frameBytes: Math.floor(((samples / 8) * bitrate * 1000) / sampleRate) + padding,
    isMono: fourth >> 6 === 3,
    isMPEG1,
  };
}

// MPEG 1 is version 3, MPEG 2 is 2 and MPEG 2.5 is 0.
function pickRateTable(version: number): 0 | 2 | 3 {
  if (version === 3) {
    return 3;
  }

  return version === 2 ? 2 : 0;
}

function isSync(bytes: Uint8Array, at: number): boolean {
  return at + 2 <= bytes.length && bytes[at] === 0xff && ((bytes[at + 1] ?? 0) & 0xe0) === 0xe0;
}

function findFrameCount(bytes: Uint8Array, at: number, header: FrameHeader): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const sideInfo = pickSideInfoBytes(header);
  const xing = at + 4 + sideInfo;
  const vbri = at + 4 + 32;
  const xingTag = String.fromCodePoint(...bytes.subarray(xing, xing + 4));

  if ((xingTag === 'Xing' || xingTag === 'Info') && xing + 12 <= bytes.length) {
    return (view.getUint32(xing + 4, false) & 1) === 1 ? view.getUint32(xing + 8, false) : null;
  }

  const vbriTag = String.fromCodePoint(...bytes.subarray(vbri, vbri + 4));

  return vbriTag === 'VBRI' && vbri + 18 <= bytes.length ? view.getUint32(vbri + 14, false) : null;
}

// The bytes between a frame's header and its Xing tag.
function pickSideInfoBytes(header: FrameHeader): number {
  if (header.isMPEG1) {
    return header.isMono ? 17 : 32;
  }

  return header.isMono ? 9 : 17;
}
