// What a browser image does with its Chromium: it starts, and it draws Chinese, Japanese and Thai
// text. Two different characters of one script draw different pictures only when a font holds their
// glyphs, because a missing glyph draws the same empty box for every character.
export function buildBrowserProbe(launchOptions: Record<string, unknown>): string {
  return `
const { chromium } = require('/app/node_modules/playwright-core');

async function drawText(browser, text) {
  const page = await browser.newPage();

  await page.setContent('<body style="margin:0;font-size:64px">' + text + '</body>');

  const picture = await page.screenshot();

  await page.close();

  return picture.toString('base64');
}

const browser = await chromium.launch(${JSON.stringify(launchOptions)});

const pairs = [['漢', '字'], ['あ', 'ア'], ['ก', 'ข']];

for (const [first, second] of pairs) {
  const drawn = await Promise.all([drawText(browser, first), drawText(browser, second)]);

  if (drawn[0] === drawn[1]) {
    throw new Error('no font draws ' + first + ' and ' + second + ' as different glyphs');
  }
}

await browser.close();
`;
}
