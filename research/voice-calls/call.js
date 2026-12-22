const el = (id) => document.getElementById(id);
const call = el('call'),
  mute = el('mute'),
  state = el('state'),
  tool = el('tool'),
  clock = el('time');
const labels = {
  calendar: 'Read Friday’s calendar',
  recent_text: 'Read the two train options',
  platform: 'Checked the platform',
  start_task: 'Simulated a background task',
  refused: 'Refused an incomplete lookup',
};
const mark = el('mark'),
  save = el('save');
let current, lastLog;
save.onclick = () => {
  if (!lastLog) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(lastLog)], { type: 'application/json' }));
  a.download = 'nixie-call-' + Date.now() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function log(s, event, details = {}) {
  s.events.push({ ms: Math.round(performance.now() - s.opened), event, ...details });
}
mark.onclick = () => {
  if (!current) return;
  log(current, 'marker');
  mark.textContent = 'Mark interruption (' + ++current.marks + ')';
};
function finish(s, message) {
  if (current !== s) return;
  current = null;
  mark.hidden = true;
  if (s.started) {
    log(s, 'ended');
    save.hidden = false;
    lastLog = s.events;
  }
  clearInterval(s.timer);
  clearTimeout(s.pauseTimer);
  tool.textContent = '';
  s.socket?.close();
  s.stream?.getTracks().forEach((t) => t.stop());
  s.node?.disconnect();
  s.context?.close().catch(reportError);
  document.body.dataset.mode = 'idle';
  state.textContent = message;
  call.textContent = 'Start call';
  mute.hidden = true;
}
async function start() {
  const s = { muted: false, events: [], marks: 0, opened: performance.now() };
  save.hidden = true;
  lastLog = undefined;
  current = s;
  state.textContent = 'Connecting…';
  tool.textContent = '';
  clock.textContent = '00:00';
  document.body.dataset.mode = 'connecting';
  call.textContent = 'Cancel';
  try {
    s.context = new AudioContext({ sampleRate: 24000, latencyHint: 'interactive' });
    await s.context.resume();
    if (s.context.sampleRate !== 24000) throw Error();
    await s.context.audioWorklet.addModule('/audio.js');
    if (s !== current) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: false,
      },
    });
    if (s !== current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    s.stream = stream;
    const { echoCancellation, noiseSuppression, autoGainControl } = stream
      .getAudioTracks()[0]
      .getSettings();
    log(s, 'microphone', { echoCancellation, noiseSuppression, autoGainControl });
    stream.getAudioTracks()[0].onended = () => finish(s, 'Microphone disconnected');
    const node = (s.node = new AudioWorkletNode(s.context, 'call-audio', {
      outputChannelCount: [1],
    }));
    const url = new URL('/call', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = (s.socket = new WebSocket(url));
    const filter = s.context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 130;
    filter.Q.value = -3;
    s.context
      .createMediaStreamSource(stream)
      .connect(filter)
      .connect(node)
      .connect(s.context.destination);
    let calibrated = false,
      ready = false;
    function startAudio() {
      if (!ready || !calibrated || s.started) return;
      node.port.postMessage('ready');
      s.started = performance.now();
      state.textContent = 'Listening';
      call.textContent = 'Hang up';
      mark.hidden = false;
      mark.textContent = 'Mark interruption';
      mute.hidden = false;
      mute.textContent = 'Mute';
      mute.setAttribute('aria-pressed', 'false');
      document.body.dataset.mode = 'live';
      s.timer = setInterval(() => {
        const seconds = Math.floor((performance.now() - s.started) / 1000);
        clock.textContent = [Math.floor(seconds / 60), seconds % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':');
      }, 250);
    }
    ws.binaryType = 'arraybuffer';
    ws.onclose = () => finish(s, 'Disconnected · check the server or call limit');
    ws.onerror = () => finish(s, 'Could not connect · check the server or call limit');
    ws.onmessage = ({ data }) => {
      if (current !== s) return;
      if (data instanceof ArrayBuffer) {
        log(s, 'packet', { samples: data.byteLength / 2 });
        node.port.postMessage(data, [data]);
        return;
      }
      const event = JSON.parse(data);
      log(s, 'relay.' + event.type, event.stage ? { stage: event.stage } : {});
      if (event.type === 'ready') {
        ready = true;
        startAudio();
      }
      if (event.type === 'heard' || event.type === 'response' || event.type === 'finished')
        node.port.postMessage(event.type);
      if (event.type === 'tool') tool.textContent = labels[event.name] ?? 'Lookup';
      if (event.type === 'retry')
        tool.textContent = event.stage
          ? 'Missed that · please repeat'
          : 'No answer · try asking again';
      if (event.type === 'response' && tool.textContent === 'Missed that · please repeat')
        tool.textContent = '';
      if (event.type === 'heard' && tool.textContent === 'Paused for your voice')
        tool.textContent = '';
      if (event.type === 'end') finish(s, event.reason);
    };
    node.port.onmessage = ({ data }) => {
      if (s !== current) return;
      if (typeof data === 'string') log(s, 'browser.' + data);
      else if (!(data instanceof ArrayBuffer)) {
        log(s, 'levels', data);
        return;
      }
      if (data === 'overlap' || data === 'quiet' || data === 'drained') {
        if (ws.readyState === WebSocket.OPEN) ws.send(data);
        return;
      }
      if (data === 'calibrated') {
        calibrated = true;
        startAudio();
        return;
      }
      if (data instanceof ArrayBuffer) {
        if (ws.bufferedAmount > 960 * 50) {
          finish(s, 'Connection too slow · retry');
          return;
        }
        if (ws.readyState === WebSocket.OPEN) ws.send(s.muted ? new ArrayBuffer(960) : data);
        return;
      }
      if (data === 'paused') {
        tool.textContent = 'Paused for your voice';
        clearTimeout(s.pauseTimer);
        s.pauseTimer = setTimeout(() => {
          if (current === s && tool.textContent === 'Paused for your voice') tool.textContent = '';
        }, 1250);
      }
      if (data === 'playing' || data === 'listening') {
        s.playing = data === 'playing';
        if (s.playing && tool.textContent === 'Paused for your voice') tool.textContent = '';
        document.body.dataset.mode = s.playing ? 'speaking' : 'live';
        state.textContent = s.playing ? 'Speaking' : s.muted ? 'Muted' : 'Listening';
      }
    };
  } catch (error) {
    finish(
      s,
      error.name === 'NotAllowedError'
        ? 'Allow microphone access to call'
        : 'Check the microphone and browser audio',
    );
  }
}
call.onclick = () => (current ? finish(current, 'Call ended') : start());
mute.onclick = () => {
  const s = current;
  if (!s?.node) return;
  s.muted = !s.muted;
  log(s, s.muted ? 'mute' : 'unmute');
  s.stream.getAudioTracks()[0].enabled = !s.muted;
  s.node.port.postMessage(s.muted ? 'mute' : 'unmute');
  mute.textContent = s.muted ? 'Unmute' : 'Mute';
  mute.setAttribute('aria-pressed', String(s.muted));
  if (!s.playing) state.textContent = s.muted ? 'Muted' : 'Listening';
};
window.addEventListener('pagehide', () => {
  if (current) finish(current, 'Call ended');
});
