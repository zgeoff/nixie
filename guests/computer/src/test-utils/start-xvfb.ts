// Starts a virtual X display and returns it, such as ":412", once it accepts connections. Chromium
// locks its profile only when it opens on a display, so a test of that lock needs one. The display
// listens on the abstract socket only: a host that cannot bind the socket file still works.
export async function startXvfb(): Promise<{ display: string; stop: () => void }> {
  const display = `:${String(100 + Math.floor(Math.random() * 900))}`;

  const xvfb = Bun.spawn(
    [
      'Xvfb',
      display,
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

  // Xvfb writes the display number to this pipe when it is ready
  await xvfb.stdout.getReader().read();

  return {
    display,
    stop: () => {
      xvfb.kill();
    },
  };
}
