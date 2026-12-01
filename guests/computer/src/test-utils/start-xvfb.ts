// Starts a virtual X display and returns it, such as ":412", once it accepts connections. Chromium
// locks its profile only when it opens on a display, so a test of that lock needs one. The display
// listens on the abstract socket only: a host that cannot bind the socket file still works.
export async function startXvfb(): Promise<{ display: string; stop: () => void }> {
  // Xvfb picks a free display itself and writes its number to the pipe once it is ready
  const xvfb = Bun.spawn(
    [
      'Xvfb',
      '-displayfd',
      '1',
      '-nolisten',
      'unix',
      '-nolisten',
      'tcp',
      '-screen',
      '0',
      '1280x800x24',
    ],
    { stdout: 'pipe', stderr: 'ignore' },
  );

  // Xvfb closes the pipe after it writes the number, or when it exits without one
  const written = await new Response(xvfb.stdout).text();

  const number = /^(?<number>\d+)\n/u.exec(written)?.groups?.['number'];

  if (number === undefined) {
    xvfb.kill();
    throw new Error('Xvfb exited without naming a display');
  }

  return {
    display: `:${number}`,
    stop: () => {
      xvfb.kill();
    },
  };
}
