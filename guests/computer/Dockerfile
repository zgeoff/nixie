# The computer image: Bun, a virtual display with a window manager, headed Chromium, a terminal and
# a VNC server, and the computer guest bundled into one file beside Playwright's own package. Build
# it into impd from the repo root. impd refuses a FROM that names its image with a variable, so each
# FROM writes out the Bun version in .bun-version.
#
# xdotool injects the screen tools' pointer and key events, x11-utils (xprop, xwininfo) reads the
# windows, and scrot takes the desktop's picture. The guest runs each as the `screen` account.
#
# ffmpeg and imagemagick (its `magick` command) give the terminal a video and an image editor. Like
# the other tools in the first apt line, they have no version pin: each build installs what the
# distro's mirror holds then, and the image's size budget catches a build that grows. The libraries
# and fonts that Chromium needs have an exact version.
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

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build
WORKDIR /src
COPY . .
# --development, because tiny-invariant drops each message in a production build
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build guests/computer/src/main.ts --target bun --development --external playwright-core --outfile /out/computer.js \
  && bun build guests/computer/src/shell/bridge-main.ts --target bun --outfile /out/bridge.js \
  && cp -rL guests/computer/node_modules/playwright-core /out/playwright-core

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN apt-get update \
  && apt-get install -y --no-install-recommends git curl ca-certificates python3 jq unzip iproute2 util-linux procps xvfb openbox xterm x11vnc xdotool x11-utils scrot ffmpeg imagemagick \
    libasound2t64=1.2.14-1+deb13u1 \
    libatk-bridge2.0-0t64=2.56.2-1+deb13u2 \
    libatk1.0-0t64=2.56.2-1+deb13u2 \
    libatspi2.0-0t64=2.56.2-1+deb13u2 \
    libcairo2=1.18.4-1+b1 \
    libcups2t64=2.4.10-3+deb13u2 \
    libdbus-1-3=1.16.2-2 \
    libdrm2=2.4.124-2 \
    libgbm1=25.0.7-2+deb13u1 \
    libglib2.0-0t64=2.84.4-3~deb13u5 \
    libnspr4=2:4.36-1 \
    libnss3=2:3.110-1+deb13u5 \
    libpango-1.0-0=1.56.3-1 \
    libx11-6=2:1.8.12-1 \
    libxcb1=1.17.0-2+b1 \
    libxcomposite1=1:0.4.6-1 \
    libxdamage1=1:1.1.6-1+b2 \
    libxext6=2:1.3.4-1+b3 \
    libxfixes3=1:6.0.0-2+b4 \
    libxkbcommon0=1.7.0-2 \
    libxrandr2=2:1.5.4-1+b3 \
    fonts-noto-color-emoji=2.051-0+deb13u1 \
    fonts-unifont=1:15.1.01-1 \
    libfontconfig1=2.15.0-2.3 \
    libfreetype6=2.13.3+dfsg-1+deb13u2 \
    xfonts-scalable=1:1.0.3-1.3 \
    fonts-liberation=1:2.1.5-3 \
    fonts-ipafont-gothic=00303-23 \
    fonts-wqy-zenhei=0.9.45-8 \
    fonts-tlwg-loma-otf=1:0.7.3-1 \
    fonts-freefont-ttf=20211204+svn4273-2 \
  && dpkg --purge --force-depends libglx-mesa0 libgl1-mesa-dri mesa-libgallium libllvm19 libz3-4 \
  && rm -rf /var/lib/apt/lists/*
RUN groupadd -g 1001 chrome \
  && useradd -u 1001 -g 1001 -m -d /home/chrome -s /usr/sbin/nologin chrome \
  && groupadd -g 1002 terminal \
  && useradd -u 1002 -g 1002 -M -d /home/computer -s /bin/bash terminal \
  && groupadd -g 1003 screen \
  && useradd -u 1003 -g 1003 -m -d /home/screen -s /usr/sbin/nologin screen \
  && install -d -m 1775 -o root -g terminal /home/computer
COPY --from=build /out/playwright-core /app/node_modules/playwright-core
RUN bun /app/node_modules/playwright-core/cli.js install --no-shell chromium \
  && chmod -R a+rX /opt/browsers
RUN chrome="$(find /opt/browsers -path '*/chromium-*' -name chrome -type f | head -n 1)" \
  && test -n "$chrome" \
  && printf '#!/bin/sh\nexec setpriv --reuid=1001 --regid=1001 --clear-groups env HOME=/home/chrome %s "$@"\n' "$chrome" > /usr/local/bin/nixie-chromium \
  && chmod 755 /usr/local/bin/nixie-chromium
COPY --from=build /out/computer.js /app/computer.js
COPY --from=build /out/bridge.js /app/bridge.js
ENTRYPOINT ["/usr/local/bin/bun", "/app/computer.js"]
