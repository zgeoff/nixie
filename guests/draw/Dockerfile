# The image that draws previews of a screen and unpacks the packages of widgets: Bun, headless Chromium
# and the drawing program bundled into one file beside Playwright's own package. nixie copies what to
# draw into a sandbox that runs it with no network, and copies the picture out. Build it from the repo
# root with docker build -f guests/draw/Dockerfile. A FROM names its image without a variable, so each
# FROM writes out the Bun version in .bun-version.
#
# Only the headless shell is installed, because the program never opens a window. The apt packages are
# the lists that Playwright names for Chromium on Debian 13, without xvfb. The image does not use
# `install --with-deps`, which adds the Mesa software renderer (libLLVM, libgallium and libz3, about
# 50 MB compressed): Chromium paints with its own SwiftShader. libgbm1 depends on Mesa, so the same
# layer purges its packages after apt installs them, with dpkg's dependency check off. Each apt package
# has an exact version, so a rebuild installs the same libraries and fonts.

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS build
WORKDIR /src
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts \
  && bun build adapters/draw-chromium/src/main.ts --target bun --external playwright-core --outfile /out/draw.js \
  && cp -rL adapters/draw-chromium/node_modules/playwright-core /out/playwright-core

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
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
COPY --from=build /out/playwright-core /app/node_modules/playwright-core
RUN bun /app/node_modules/playwright-core/cli.js install chromium-headless-shell \
  && chmod -R a+rX /opt/browsers
COPY --from=build /out/draw.js /app/draw.js

# nixie runs the program as the user bun, by its number, in /work
RUN mkdir -p /work && chown bun:bun /work
WORKDIR /work
CMD ["bun", "/app/draw.js"]
