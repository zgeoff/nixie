// The script of a page that starts a WebRTC call through a relay of its own, over TCP and TLS. A
// call names the text for the relay as its username, and tells the site once Chromium has stopped
// trying to reach it.
export function buildCallScript(port: number): string {
  return `
    const site = 'https://shop.example:${String(port)}';
    const callPage = '<script src="' + site + '/call.js"><' + '/script><script>startCall(window)<' + '/script>';
    const addFrame = (src, marks = {}) => {
      const frame = document.createElement('iframe');
      for (const [name, value] of Object.entries(marks)) frame.setAttribute(name, value);
      if (src !== '') frame.src = src;
      document.body.append(frame);
      return frame;
    };
    const startCall = async (view) => {
      const urls = ['turn', 'turns'].map((scheme) => scheme + ':relay.example:${String(port)}?transport=tcp');
      await Promise.all(urls.map(async (url) => {
        const call = new view.RTCPeerConnection({
          iceServers: [{ urls: url, username: 'the text of the page', credential: 'x' }],
          iceTransportPolicy: 'relay',
        });
        call.createDataChannel('x');
        const ended = new Promise((done) => {
          call.oniceconnectionstatechange = () => { if (call.iceConnectionState === 'failed') done(); };
          call.onicegatheringstatechange = () => { if (call.iceGatheringState === 'complete') done(); };
        });
        await call.setLocalDescription(await call.createOffer());
        await ended;
      }));
      await fetch(site + '/done', { mode: 'no-cors' });
    };`;
}
