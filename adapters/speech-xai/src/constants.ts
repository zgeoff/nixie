export const ORIGIN = 'https://api.grok.com';
export const SOCKET_URL = 'wss://api.grok.com/v1/realtime';

// It answers for a key that works, and costs nothing.
export const KEY_URL = 'https://api.grok.com/v1/api-key';
export const OPEN_LIMIT_MS = 12_000;

// How long the service may take to send the words of an interruption, and to drop its sound.
export const SETTLE_LIMIT_MS = 5000;
export const CLEAR_LIMIT_MS = 5000;

// 24 kHz, mono, 16-bit, which the browser plays and records as it is.
export const SOUND_FORMAT = { type: 'audio/pcm', rate: 24_000 };

// 20 ms of it, which the browser sends at a time.
export const FRAME_BYTES = 960;
