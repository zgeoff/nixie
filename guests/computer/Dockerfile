# The computer image: Bun, a virtual display with a window manager, headed Chromium, a terminal and
# a VNC server, and the computer guest bundled into one file beside Playwright's own package. Build
# it into impd from the repo root. impd refuses a FROM that names its image with a variable, so each
# FROM writes out the Bun version in .bun-version.
#
# xdotool injects the screen tools' pointer and key events, x11-utils (xprop, xwininfo) reads the
# windows, and scrot takes the desktop's picture. The guest runs each as the `screen` account.
#
# ffmpeg and imagemagick (its `magick` command) give the terminal a video and an image editor. Like
# every apt package here, they have no version pin: each build installs what the distro's mirror
# holds then, and the image's size budget catches a build that grows.
#
# Chromium's system libraries and fonts are the lists that Playwright 1.65.1 names for Chromium on
# Debian 13. The image does not use `install --with-deps`, which adds the Mesa software renderer
# (libLLVM, libgallium and libz3, about 50 MB compressed): Chromium paints with its own SwiftShader.
# libgbm1 and xvfb depend on Mesa, so the same layer purges its packages after apt installs them,
# with dpkg's dependency check off. Only the headed Chromium is installed, because the headless
# shell is a second browser that nothing here starts. Update the lists with the pinned Playwright
# version.
#
# The guest runs as root. It starts the display, the window manager and the VNC server as the
# `screen` account, Chromium as `chrome`, and the terminal and every command as `terminal`. The ids
# below must match desktop-layout.ts, and a test checks that they do.

FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4 AS build
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build guests/computer/src/main.ts --target bun --external playwright-core --outfile /out/computer.js \
  && bun build guests/computer/src/shell/bridge-main.ts --target bun --outfile /out/bridge.js \
  && cp -rL guests/computer/node_modules/playwright-core /out/playwright-core

FROM oven/bun:1.4.4-slim@sha256:1846adf22496bd711036aae8be147e57bdebbaea2e5264e3e0b5af1db187d9a4
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
COPY --from=build /out/playwright-core /app/node_modules/playwright-core
RUN apt-get update \
  && apt-get install -y --no-install-recommends git curl ca-certificates python3 jq unzip iproute2 util-linux procps xvfb openbox xterm x11vnc xdotool x11-utils scrot ffmpeg imagemagick \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libdrm2 libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 libxfixes3 libxkbcommon0 libxrandr2 \
    fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 xfonts-scalable fonts-liberation fonts-ipafont-gothic fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
  && dpkg --purge --force-depends libglx-mesa0 libgl1-mesa-dri mesa-libgallium libllvm19 libz3-4 \
  && bun /app/node_modules/playwright-core/cli.js install --no-shell chromium \
  && rm -rf /var/lib/apt/lists/* \
  && chmod -R a+rX /opt/browsers
RUN groupadd -g 1001 chrome \
  && useradd -u 1001 -g 1001 -m -d /home/chrome -s /usr/sbin/nologin chrome \
  && groupadd -g 1002 terminal \
  && useradd -u 1002 -g 1002 -M -d /home/computer -s /bin/bash terminal \
  && groupadd -g 1003 screen \
  && useradd -u 1003 -g 1003 -m -d /home/screen -s /usr/sbin/nologin screen \
  && install -d -m 1775 -o root -g terminal /home/computer
RUN chrome="$(find /opt/browsers -path '*/chromium-*' -name chrome -type f | head -n 1)" \
  && test -n "$chrome" \
  && printf '#!/bin/sh\nexec setpriv --reuid=1001 --regid=1001 --clear-groups env HOME=/home/chrome %s "$@"\n' "$chrome" > /usr/local/bin/nixie-chromium \
  && chmod 755 /usr/local/bin/nixie-chromium
COPY --from=build /out/computer.js /app/computer.js
COPY --from=build /out/bridge.js /app/bridge.js
ENTRYPOINT ["/usr/local/bin/bun", "/app/computer.js"]
