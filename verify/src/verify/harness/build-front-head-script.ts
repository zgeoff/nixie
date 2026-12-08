import {
  buildFakeAudioDropScript,
  buildFakeMicrophoneScript,
  buildLoopbackPeerScript,
} from '@heynixie/web/test-utils';

// The scripts that every page of the test build runs first: a drop of an MP3 that the verify browser
// cannot choose, and with calls on, a silent microphone and a peer connection that answers. A
// semicolon ends each script, because a newline alone calls one script's result with the next.
export function buildFrontHeadScript(isCallsOn: boolean): string {
  return [
    buildFakeAudioDropScript({ fileName: 'harbour.mp3', seconds: 60 }),
    ...(isCallsOn
      ? [buildFakeMicrophoneScript({ answer: 'allow' }), buildLoopbackPeerScript()]
      : []),
  ].join(';\n');
}
