import { expect, onTestFinished, test } from 'bun:test';
import { buildPageFrame } from '@heynixie/wire/fetch';
import { renderOrigin } from '@heynixie/wire/render';
import { buildMockRenderRequest, readPNGSize, startLoopbackProbe } from '@heynixie/wire/test-utils';
import { drawPicture } from './draw-picture';

test.each([
  { width: 1872, height: 1404, pixelRatio: 2 },
  { width: 1873, height: 1404, pixelRatio: 2 },
  { width: 1233, height: 1251, pixelRatio: 2.5 },
])('it draws a picture of $width by $height pixels at ratio $pixelRatio', async (row) => {
  const reply = await drawPicture(buildMockRenderRequest(row));

  const size = reply.kind === 'picture' ? readPNGSize(Buffer.from(reply.base64, 'base64')) : reply;

  expect(size).toStrictEqual({ width: row.width, height: row.height });
});

// A picture of 8000 by 6000 pixels takes up to 5 s to draw, past the unit lane's limit, so each
// row is larger than any real screen in one direction only.
test.each([
  { width: 8000, height: 600 },
  { width: 600, height: 8000 },
])('it draws a picture of $width by $height pixels, larger than any real screen', async (row) => {
  const reply = await drawPicture(buildMockRenderRequest({ ...row, pixelRatio: 2 }));

  const size = reply.kind === 'picture' ? readPNGSize(Buffer.from(reply.base64, 'base64')) : reply;

  expect(size).toStrictEqual({ width: row.width, height: row.height });
});

test('it runs a local module in a sandboxed widget and applies new inputs without reloading', async () => {
  const request = buildMockRenderRequest({
    script: `
    const frame=document.createElement('iframe');
    frame.sandbox='allow-scripts';
    frame.src='pages/0/index.html';
    window.addEventListener('message',event=>{
      if(event.data.type==='ready'){
        frame.contentWindow.postMessage({nixie:true,type:'message',data:'early'},'*');
        frame.contentWindow.postMessage({nixie:true,type:'inputs',data:{day:'Tuesday'}},'*');
        frame.contentWindow.postMessage({nixie:true,type:'message',data:'current'},'*');
      } else if(event.data.type==='event') {
        console.error(event.data.data);
        window.__nixieReady=true;
      }
    });
    document.body.append(frame);
  `,
  });

  const frame = buildPageFrame({
    html: '<script type="module" src="./chart.js"></script>',
    widgetBase: `${renderOrigin}pages/0/`,
    inputs: { day: 'Monday' },
    imageBase: `${renderOrigin}images/`,
    images: new Map(),

    packageBases: [],
    fetches: { declared: [], replies: {} },
    isPolicyInline: true,
  });

  const script = `const first=nixie.inputs.day;
    nixie.onInputsChanged(next=>nixie.onMessage(message=>nixie.send('updated',[first,next.day,nixie.inputs.day,message].join('/'))));`;

  request.files.push(
    {
      path: 'pages/0/index.html',
      mediaType: 'text/html',
      base64: Buffer.from(frame.document).toString('base64'),
    },
    {
      path: 'pages/0/chart.js',
      mediaType: 'text/javascript',
      base64: Buffer.from(script).toString('base64'),
    },
  );

  const result = await drawPicture(request);

  const errors = result.kind === 'picture' ? result.errors : result;

  expect(errors).toStrictEqual(['Monday/Tuesday/Tuesday/current']);
});

test('it returns the errors a preview reports while drawing', async () => {
  const reply = await drawPicture(
    buildMockRenderRequest({
      script: "console.error('Missing chart values'); window.__nixieReady = true;",
    }),
  );

  const errors = reply.kind === 'picture' ? reply.errors : null;

  expect(errors).toStrictEqual(['Missing chart values']);
});

test('it gives the errors of a page that never gets ready', async () => {
  const reply = await drawPicture(
    buildMockRenderRequest({
      script: "Promise.reject(new Error('The chart has no rows.'));",
    }),
    500,
  );

  expect(reply).toStrictEqual({ kind: 'failed', reason: 'The chart has no rows.' });
});

test('it fetches nothing for a page that asks for a URL of its own', async () => {
  const probe = startLoopbackProbe();

  onTestFinished(() => {
    probe.stop();
  });

  const script = `fetch(${JSON.stringify(probe.url)}).catch(() => {}).finally(() => { window.__nixieReady = true; });`;

  const reply = await drawPicture(buildMockRenderRequest({ script }));

  const refused = reply.kind === 'picture' ? reply.refused : null;

  expect({ hits: probe.hits, refused }).toStrictEqual({ hits: [], refused: [probe.url] });
});
