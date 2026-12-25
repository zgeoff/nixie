// How nixie and the program that draws a screen in a sandbox find each other's files.
export const DRAW_GUEST = {
  program: ['bun', '/app/draw.js'],
  browsers: '/opt/browsers',
  folder: '/work',
  request: '/work/request.json',
  reply: '/work/reply.json',
  picture: '/work/picture.png',
  tarball: '/work/package.tgz',
  bundle: '/work/package.bundle',

  // the program runs as this account and never as root
  accountID: 1000,
} as const;

// The origin of a page that is drawn. The program answers it from the files that nixie sent, and
// nothing else answers any other.
export const DRAW_ORIGIN = 'https://screen.invalid';

// What a page in a frame may load while it is drawn, which is what the web server allows a live one.
export const DRAWN_PAGE_POLICY = [
  "default-src 'none'",
  `script-src 'unsafe-inline' ${DRAW_ORIGIN}`,
  `style-src 'unsafe-inline' ${DRAW_ORIGIN}`,
  `img-src ${DRAW_ORIGIN} data:`,
  `font-src ${DRAW_ORIGIN} data:`,
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  'sandbox allow-scripts',
].join('; ');

// The same for each other file, which a page loads and no frame opens.
export const DRAWN_FILE_POLICY = "default-src 'none'; sandbox";

// The page that draws the screen holds what it draws in this element.
export const DRAWING_ELEMENT_ID = 'drawing';
export const PACKAGE_LIMITS = { bytes: 5 * 1024 * 1024, files: 4000, pathChars: 200 } as const;
