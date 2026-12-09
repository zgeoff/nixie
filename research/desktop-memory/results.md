# Spike results: the memory and CPU of a small virtual desktop

See the [README](README.md#answer) for the summary.

## Question

1. How much memory and CPU does a virtual desktop add to the headless Chromium sandbox?
2. What does watching the desktop cost, over VNC and over a Chromium screencast?
3. What is the smallest imp that can run the watched desktop?

## Setup

| Component       | Version                                            |
| --------------- | -------------------------------------------------- |
| Guest OS        | Ubuntu 24.04.5, 2 vCPUs, 1024 MiB                  |
| Xvfb            | 2:21.1.12-1ubuntu1.9                               |
| x11vnc          | 0.9.16-10                                          |
| openbox         | 3.6.1-12build5                                     |
| xterm           | 390-1ubuntu3                                       |
| VNC viewer      | tigervnc-viewer                                    |
| Bun             | 1.4.4                                              |
| playwright-core | 1.65.1                                             |
| Chromium        | Playwright build 1255; headless shell 159.0.8154.6 |

We used Playwright's Chromium builds because Ubuntu's `chromium` apt package only installs a snap.

[`setup.sh`](setup.sh) installs the packages in a fresh imp. [`run.ts`](run.ts) runs one scenario
and prints one JSON line. [`sweep.sh`](sweep.sh) runs a scenario several times, drops the file cache
before each run and counts out-of-memory events in the kernel log.

### How `run.ts` measures the scenarios

1. For a desktop scenario, start Xvfb at 1280x800, openbox and an xterm that prints the date every 5
   seconds.
2. Launch Chromium with `--no-sandbox`, open example.com and the BBC News front page, and bring the
   news page to the front.
3. Start the scenario's load. Scrolling scenarios send a mouse wheel event every 60 ms.
   `desktop-vnc` starts x11vnc and runs the viewer on a second display to measure the viewer's cost
   separately. `desktop-cdp` starts a Chromium screencast and acknowledges each frame.
4. Wait 25 seconds. Then sample for 30 seconds, reading `/proc` for the memory and CPU time of each
   process, and `/proc/meminfo` every 2 seconds.

Read the figures for each measurement as follows.

- "Used" is `MemTotal` less `MemAvailable`. It includes about 165 MiB for the guest OS alone.
- RSS and PSS are the resident and the proportional memory of Chromium's processes. PSS divides each
  shared page among the processes that map it, so it counts the memory once.
- CPU is a percentage of one core, from each process's CPU time over the window. Machine CPU is the
  busy share of both vCPUs.

We ran Chromium as root with `--no-sandbox` and `--disable-dev-shm-usage`. In nixie's guest,
Chromium runs with its sandbox on.

## Scenarios

We took the median of 3 measurements per scenario.

| Scenario                                                               | Used MiB                         | Chromium RSS / PSS MiB | CPU                                                         |
| ---------------------------------------------------------------------- | -------------------------------- | ---------------------- | ----------------------------------------------------------- |
| 1a headless shell (nixie's build), example.com and bbc.com/news        | 467                              | 661 / 334              | Chromium 3%, machine 1.5%                                   |
| 1b headless full Chromium, same pages                                  | 553                              | 1211 / 477             | Chromium 2.8%                                               |
| 2 desktop idle: Xvfb, openbox, headed Chromium, xterm                  | 576                              | 1289 / 540             | Chromium 3.1%, machine 1.6%                                 |
| 3 desktop watched: x11vnc and a viewer, page scrolling                 | 653, or about 610 without viewer | 1343 / 571             | x11vnc 10%, Xvfb 7%, Chromium 24%, viewer 4.5%, machine 24% |
| 3c page scrolling, a screencast consumer at about 32 frames per second | 654                              | 1383 / 605             | Chromium 57%, machine 31%                                   |
| 3d page scrolling, nobody watching, an unthrottled scroll loop         | 983                              | 1220 / 703             | Chromium 51%, machine 90%                                   |

The harness's `bun` process held 85 MiB in every row.

Scenario 3d used the most memory and machine CPU. With nobody watching, the loop scrolled as fast as
Chromium would take events, and the machine reached 90% busy. The memory use was still changing as
the page cache filled. The cache accounts for most of the 983 MiB measured.

### Memory of each extra process

| Process | PSS MiB |
| ------- | ------- |
| Xvfb    | 17      |
| openbox | 11      |
| xterm   | 4       |
| x11vnc  | 14      |

- The desktop uses about 110 MiB more than idle headless shell. Full headless Chromium costs about
  86 MiB more than headless shell, and a headed window adds a little more.
- Chromium used more CPU with the screencast consumer than with x11vnc. We measured them at
  different frame rates, so treat the comparison as approximate.

## Size sweep

We reduced the imp's memory in steps of 64 MiB and measured scenario 3 three times at each size.

| Size MiB | Result                                              | Used MiB  | Machine CPU |
| -------- | --------------------------------------------------- | --------- | ----------- |
| 1024     | held                                                | about 650 |             |
| 768      | held                                                | 619       | 26%         |
| 704      | held in 3 of 3 runs                                 | 603       | 36%         |
| 640      | 1 of 3 runs crashed the harness, no kernel OOM kill |           |             |

The desktop completed all 3 measurements at 704 MiB, the smallest size where it did so. We do not
know the cause of the crash at 640 MiB. The kernel logged no out-of-memory kill.

## Untested

- Chromium with its sandbox on, as nixie's guest runs it.
- Sizes above 1024 MiB, because the test host could not create them.
- VNC and the screencast at the same frame rate.
- A real viewer over a network, with its encoding and bandwidth cost.
- Several pages scrolling at once, video, and a long-lived desktop with window churn.
- A desktop with a larger display than 1280x800.
