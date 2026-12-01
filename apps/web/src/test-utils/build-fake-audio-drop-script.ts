export interface FakeAudioDropScriptOptions {
  // the name of the file that the page drops
  readonly fileName: string;

  // the length of the file, which is silence in constant bitrate MP3 frames
  readonly seconds: number;
}

// The script that stands in for a person who drags an MP3 file onto the message box, in a browser
// that cannot choose a file. Pressing Control+Shift+Y drops the file onto the form that holds the
// message box, and the page takes it as it takes a drop from the desktop.
export function buildFakeAudioDropScript(options: FakeAudioDropScriptOptions): string {
  return `(() => {
  const frameBytes = 417;
  const frames = Math.max(Math.round((${JSON.stringify(options.seconds)} * 44100) / 1152), 2);
  window.addEventListener('keydown', (event) => {
    if (!event.ctrlKey || !event.shiftKey || event.code !== 'KeyY') {
      return;
    }
    const form = document.querySelector('textarea')?.closest('form');
    if (!form) {
      return;
    }
    const bytes = new Uint8Array(frames * frameBytes);
    for (let frame = 0; frame < frames; frame += 1) {
      bytes.set([0xff, 0xfb, 0x90, 0x00], frame * frameBytes);
    }
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], ${JSON.stringify(options.fileName)}, { type: 'audio/mpeg' }));
    form.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  });
})()`;
}
