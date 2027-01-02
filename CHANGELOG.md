# Changelog

## [0.231.0](https://github.com/zgeoff/nixie/compare/v0.230.0...v0.231.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **memory:** the memory operations no longer refuse with own-notes-not-allowed.
* **kernel:** the kernel no longer exports StillWorkingError, a probe can't answer working, and the API no longer returns working as the state of a pending send or as what a check found.

### Code Refactoring

* **kernel:** drop the still-working state of a send ([#3220](https://github.com/zgeoff/nixie/issues/3220)) ([097e9cb](https://github.com/zgeoff/nixie/commit/097e9cbb7e6c84a93fb8b8584d99e5e019862c18))
* **memory:** drop the permission for self-notes ([#3221](https://github.com/zgeoff/nixie/issues/3221)) ([9aa113b](https://github.com/zgeoff/nixie/commit/9aa113b9efdcfdf11125b610404831216c0e2cae))

## [0.230.0](https://github.com/zgeoff/nixie/compare/v0.229.0...v0.230.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* drop the one-time account and agent upgrades ([#3216](https://github.com/zgeoff/nixie/issues/3216))

### Bug Fixes

* **web:** open each page at the top of its scrolling panel ([77165d2](https://github.com/zgeoff/nixie/commit/77165d265932e05586a2fa8a22ce7d9f3af3b8eb))


### Code Refactoring

* drop the one-time account and agent upgrades ([#3216](https://github.com/zgeoff/nixie/issues/3216)) ([ceb02aa](https://github.com/zgeoff/nixie/commit/ceb02aaaf5ac2c5019e9ebc10b2719b08fef0b09))

## [0.229.0](https://github.com/zgeoff/nixie/compare/v0.228.0...v0.229.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **threads:** drop run limits and old stored shapes ([#3214](https://github.com/zgeoff/nixie/issues/3214))

### Code Refactoring

* **threads:** drop run limits and old stored shapes ([#3214](https://github.com/zgeoff/nixie/issues/3214)) ([c1aded8](https://github.com/zgeoff/nixie/commit/c1aded8fd257dcf9577ff07aa672a6522becd2d1))

## [0.228.0](https://github.com/zgeoff/nixie/compare/v0.227.0...v0.228.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **kernel:** drop shapes that only older releases used ([#3211](https://github.com/zgeoff/nixie/issues/3211))

### Code Refactoring

* **kernel:** drop shapes that only older releases used ([#3211](https://github.com/zgeoff/nixie/issues/3211)) ([d378164](https://github.com/zgeoff/nixie/commit/d3781642f0b070b6af21edd5b5df0edcb8d9f7d5))

## [0.227.0](https://github.com/zgeoff/nixie/compare/v0.226.0...v0.227.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **models:** share accounts and allow each use separately ([#3205](https://github.com/zgeoff/nixie/issues/3205))

### Features

* **models:** share accounts and allow each use separately ([#3205](https://github.com/zgeoff/nixie/issues/3205)) ([19a030b](https://github.com/zgeoff/nixie/commit/19a030b4ffe80ee0aca8946c460ab5cf68c90ad6))

## [0.226.0](https://github.com/zgeoff/nixie/compare/v0.225.0...v0.226.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* bind work to actors and their grants ([#3201](https://github.com/zgeoff/nixie/issues/3201))

### Code Refactoring

* bind work to actors and their grants ([#3201](https://github.com/zgeoff/nixie/issues/3201)) ([bf3a8ef](https://github.com/zgeoff/nixie/commit/bf3a8efc7f259d4c26d5d2a86fab4755dd4a662f))

## [0.225.0](https://github.com/zgeoff/nixie/compare/v0.224.0...v0.225.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* taps on a page, computer take-overs and mandates no longer tell the original conversation. A tap goes to the thread that placed the page or, when you placed it, to the thread that published the widget. When you watch or take over the computer, the thread that asked you hears, or else the thread that used the computer last. A mandate tells the thread that proposed it. When no thread caused the news, no thread gets a message.

### Features

* send news back to the thread that caused it ([#3202](https://github.com/zgeoff/nixie/issues/3202)) ([5e2422b](https://github.com/zgeoff/nixie/commit/5e2422bae11642c654861a4fcf3c93a37207cb3c))

## [0.224.0](https://github.com/zgeoff/nixie/compare/v0.223.0...v0.224.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* nixie tells you what it can't do until it is fixed, such as use a Google account whose sign-in ended, with a line on every page and one notice. A turn that gives up in any thread counts too, and its line opens that thread. A broken Google account, a server's changed tools and a held schedule no longer post to the original conversation. An agent hears of platform issues only when its thread has a trigger for them, so ask one to watch for platform issues if you want that. nixie ignores the setting google_break_notice (NIXIE_GOOGLE_BREAK_NOTICE) and warns about it, so remove it.

### Features

* tell you about platform issues, and any agent that asks ([#3198](https://github.com/zgeoff/nixie/issues/3198)) ([40b48d2](https://github.com/zgeoff/nixie/commit/40b48d26f0c59534c397a07a5a07074208e2b7d6))

## [0.223.0](https://github.com/zgeoff/nixie/compare/v0.222.0...v0.223.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* Start fresh, Pause, Stop, "Queued sends and timers" and Retry work in every thread, and for each agent of a group, and a stopped thread reads "Paused". conversation.start-fresh and conversation.stop now require a threadID, and conversation.retry requires a threadID and takes an agentID to name one of several agents. An open page gets a refusal until you reload it.

### Features

* control any thread from its options ([#3193](https://github.com/zgeoff/nixie/issues/3193)) ([30084ac](https://github.com/zgeoff/nixie/commit/30084ac35888b8a3aed03fdaee17186f95128c29))

## [0.222.0](https://github.com/zgeoff/nixie/compare/v0.221.0...v0.222.0) (2027-01-01)


### ⚠ BREAKING CHANGES

* **store:** start new installations with current schemas ([#3168](https://github.com/zgeoff/nixie/issues/3168))

### Code Refactoring

* **store:** start new installations with current schemas ([#3168](https://github.com/zgeoff/nixie/issues/3168)) ([283b0bc](https://github.com/zgeoff/nixie/commit/283b0bcfb1aa68a9f8e4a3c5c9b9580e99d32c61))

## [0.221.0](https://github.com/zgeoff/nixie/compare/v0.220.0...v0.221.0) (2027-01-01)


### ⚠ BREAKING CHANGES

* nixie no longer reads NIXIE_WAKE_AFTER or wake_after, and warns when one is set. Set Heartbeat under Options in the thread, then remove the setting.

### Features

* set a heartbeat on any thread ([#3184](https://github.com/zgeoff/nixie/issues/3184)) ([8cd4e1b](https://github.com/zgeoff/nixie/commit/8cd4e1b398fc4c3f1e1892236a1c285a0f308cdc))

## [0.220.0](https://github.com/zgeoff/nixie/compare/v0.219.1...v0.220.0) (2027-01-01)


### Features

* **web:** forget one line of a call ([#3169](https://github.com/zgeoff/nixie/issues/3169)) ([570ea4c](https://github.com/zgeoff/nixie/commit/570ea4cd41dedbc54da5e72ee145d6c0f2bdbb36))

## [0.219.1](https://github.com/zgeoff/nixie/compare/v0.219.0...v0.219.1) (2027-01-01)


### Bug Fixes

* **web:** keep old chat messages from reappearing as pending ([#3159](https://github.com/zgeoff/nixie/issues/3159)) ([d9847ed](https://github.com/zgeoff/nixie/commit/d9847ed19aed8ca210230bc91d452eaf97f650ce))

## [0.219.0](https://github.com/zgeoff/nixie/compare/v0.218.2...v0.219.0) (2027-01-01)


### ⚠ BREAKING CHANGES

* call any thread, and send its report back there ([#3147](https://github.com/zgeoff/nixie/issues/3147))

### Features

* call any thread, and send its report back there ([#3147](https://github.com/zgeoff/nixie/issues/3147)) ([8085eda](https://github.com/zgeoff/nixie/commit/8085eda1adc49f1f4c978f63cc4fbad64741b0f0))

## [0.218.2](https://github.com/zgeoff/nixie/compare/v0.218.1...v0.218.2) (2027-01-01)


### Bug Fixes

* **web:** keep the thread beside reply details when wide ([6dd6127](https://github.com/zgeoff/nixie/commit/6dd6127aeb17470c5daf8f59c2e194681791c223))

## [0.218.1](https://github.com/zgeoff/nixie/compare/v0.218.0...v0.218.1) (2027-01-01)


### Bug Fixes

* **tests:** respect memory limits and release old fixtures ([#3123](https://github.com/zgeoff/nixie/issues/3123)) ([68cd8c4](https://github.com/zgeoff/nixie/commit/68cd8c421008c6d438c66744d272a720dcd11443))
* **web:** hide trigger notes in chat and float the work window ([#3122](https://github.com/zgeoff/nixie/issues/3122)) ([eaf8206](https://github.com/zgeoff/nixie/commit/eaf8206022278f56994fe4fa32c0a43c80f5f577))
* **web:** keep trigger notes in the transcript and float the work window ([eaf8206](https://github.com/zgeoff/nixie/commit/eaf8206022278f56994fe4fa32c0a43c80f5f577))

## [0.218.0](https://github.com/zgeoff/nixie/compare/v0.217.0...v0.218.0) (2027-01-01)


### Features

* **web:** improve forms, model setup and rule editing ([#3116](https://github.com/zgeoff/nixie/issues/3116)) ([ba75023](https://github.com/zgeoff/nixie/commit/ba75023c8c8c01441d6a5e119894bedc44a5150c))


### Bug Fixes

* count quiet and show sent files in whichever thread is used ([#3117](https://github.com/zgeoff/nixie/issues/3117)) ([82e978a](https://github.com/zgeoff/nixie/commit/82e978aeed71151863b26f8512381e05c0559c9a))
* count quiet in every thread and send files to the asking thread ([82e978a](https://github.com/zgeoff/nixie/commit/82e978aeed71151863b26f8512381e05c0559c9a))

## [0.217.0](https://github.com/zgeoff/nixie/compare/v0.216.1...v0.217.0) (2027-01-01)


### Features

* **web:** rebuild navigation and show live work in chat ([#3112](https://github.com/zgeoff/nixie/issues/3112)) ([6029dd7](https://github.com/zgeoff/nixie/commit/6029dd7079b2387b227494ebb8617b48a71d47c4))

## [0.216.1](https://github.com/zgeoff/nixie/compare/v0.216.0...v0.216.1) (2026-12-31)


### Bug Fixes

* **secrets:** let a release update the paths a saved key goes to ([#3110](https://github.com/zgeoff/nixie/issues/3110)) ([93840b5](https://github.com/zgeoff/nixie/commit/93840b53ba7e0b36f2b31e4dc5d45221666ea5f5))

## [0.216.0](https://github.com/zgeoff/nixie/compare/v0.215.0...v0.216.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* images.change-settings refuses a profile that holds dollars. Leave the price out.

### Code Refactoring

* remove saved-store tests and stop taking image prices ([#3102](https://github.com/zgeoff/nixie/issues/3102)) ([683cf45](https://github.com/zgeoff/nixie/commit/683cf457bdc8f6e2866ba8f14fd4dfd7ff8c3d6e))

## [0.215.0](https://github.com/zgeoff/nixie/compare/v0.214.0...v0.215.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **events:** migrate stored events to one shape at start ([#3103](https://github.com/zgeoff/nixie/issues/3103))

### Features

* **events:** migrate stored events to one shape at start ([#3103](https://github.com/zgeoff/nixie/issues/3103)) ([23c618d](https://github.com/zgeoff/nixie/commit/23c618d2f75f24da8fb91701ea38ff056cead2f6))

## [0.214.0](https://github.com/zgeoff/nixie/compare/v0.213.0...v0.214.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **nixie:** the reminders feature, its operations, its tools and its page are gone.

### Features

* **nixie:** remove reminders ([#3101](https://github.com/zgeoff/nixie/issues/3101)) ([7455d1e](https://github.com/zgeoff/nixie/commit/7455d1efcbf53d5889c3903cb8065f194b2eb5d5))

## [0.213.0](https://github.com/zgeoff/nixie/compare/v0.212.1...v0.213.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **threads:** let a trigger carry a note and wake a thread ([#3097](https://github.com/zgeoff/nixie/issues/3097))

### Features

* **threads:** let a trigger carry a note and wake a thread ([#3097](https://github.com/zgeoff/nixie/issues/3097)) ([99cf167](https://github.com/zgeoff/nixie/commit/99cf167f7c1b3450102a0317de154b301e3b0554))

## [0.212.1](https://github.com/zgeoff/nixie/compare/v0.212.0...v0.212.1) (2026-12-31)


### ⚠ BREAKING CHANGES

* **nixie:** a store that still holds tasks must start once on 0.211.0 before it moves to this release. 0.212.0 can still turn tasks into threads, but this release and later ones can't, and don't show them.

### Bug Fixes

* **deps:** update glob to fix advisories ([#3093](https://github.com/zgeoff/nixie/issues/3093)) ([dfc7c20](https://github.com/zgeoff/nixie/commit/dfc7c20088651136df32e9334d4bd8e250f158e9))


### Code Refactoring

* **nixie:** remove the conversion from tasks to threads ([#3091](https://github.com/zgeoff/nixie/issues/3091)) ([f4c2769](https://github.com/zgeoff/nixie/commit/f4c276930ee5b9ae44d6167feb6c6fdc35a4136f))

## [0.212.0](https://github.com/zgeoff/nixie/compare/v0.211.0...v0.212.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **contract:** remove the operations.download call ([#3088](https://github.com/zgeoff/nixie/issues/3088))

### Features

* **contract:** remove the operations.download call ([#3088](https://github.com/zgeoff/nixie/issues/3088)) ([ca6f471](https://github.com/zgeoff/nixie/commit/ca6f4717f4e28a3a55e415fafeb9dbfa9c983760))
* **kernel:** let a feature report that a send is still working ([#3090](https://github.com/zgeoff/nixie/issues/3090)) ([10b11f2](https://github.com/zgeoff/nixie/commit/10b11f2f8a04fed418a0d8f09933b446d1a753d8))
* tell no agent when you forget a note, moment or message ([#3089](https://github.com/zgeoff/nixie/issues/3089)) ([03a93cf](https://github.com/zgeoff/nixie/commit/03a93cfa81d78e8ed2c27eadb323f1c03aa6febb))

## [0.211.0](https://github.com/zgeoff/nixie/compare/v0.210.1...v0.211.0) (2026-12-31)


### ⚠ BREAKING CHANGES

* **web:** support current evergreen browsers alone ([#3087](https://github.com/zgeoff/nixie/issues/3087))
* **time:** drop a refusal that time.now never gives ([#3078](https://github.com/zgeoff/nixie/issues/3078))
* **backup:** the host's backup call no longer refuses with no-root-key-path or no-root-key.

### Features

* **backup:** carry on past missing attachments and list them ([#3068](https://github.com/zgeoff/nixie/issues/3068)) ([d105c9b](https://github.com/zgeoff/nixie/commit/d105c9b31d146db87d7bfb6758cd3588182eb986))
* **restore:** restore over a store that is damaged ([#3010](https://github.com/zgeoff/nixie/issues/3010)) ([7542cd9](https://github.com/zgeoff/nixie/commit/7542cd9db92fcb3e1e4a5f017876c53b5ca430f3))


### Bug Fixes

* **coding:** take a closed session off the list ([#3073](https://github.com/zgeoff/nixie/issues/3073)) ([e538db0](https://github.com/zgeoff/nixie/commit/e538db0c6760d95403f495ac321ee39b46c446b2))
* **computer-guest:** keep shadow roots in a saved page ([#3075](https://github.com/zgeoff/nixie/issues/3075)) ([61f28f5](https://github.com/zgeoff/nixie/commit/61f28f54258251f9114eaaa1adda6ab1d022e31c))
* **conversation:** end the open turns of an agent you retire ([#3084](https://github.com/zgeoff/nixie/issues/3084)) ([a538476](https://github.com/zgeoff/nixie/commit/a538476234fda07989ae5f14a61c6e481a877a6f))
* **deps:** override glob past its moderate advisory ([a59e4d9](https://github.com/zgeoff/nixie/commit/a59e4d91c190369db5ca8f9c28c1cefce0625f09))
* **web:** name the thread that an approval came from ([#3077](https://github.com/zgeoff/nixie/issues/3077)) ([d8a4404](https://github.com/zgeoff/nixie/commit/d8a44043f46a34d04b6a617a157ba1c12625e0e2))


### Code Refactoring

* **backup:** drop checks for files that no backup copies ([#3011](https://github.com/zgeoff/nixie/issues/3011)) ([0da7323](https://github.com/zgeoff/nixie/commit/0da7323b82166cc1d2a66eeab9a3706bae565348))
* **time:** drop a refusal that time.now never gives ([#3078](https://github.com/zgeoff/nixie/issues/3078)) ([b859711](https://github.com/zgeoff/nixie/commit/b8597117a149ca21d2750c08cad002dfefef3017))
* **web:** support current evergreen browsers alone ([#3087](https://github.com/zgeoff/nixie/issues/3087)) ([932f0da](https://github.com/zgeoff/nixie/commit/932f0da7bf17efebcc6fbe1bb4ac1a9e6580cfd9))

## [0.210.1](https://github.com/zgeoff/nixie/compare/v0.210.0...v0.210.1) (2026-12-30)


### Bug Fixes

* **moments:** count the week's moments without naming tasks ([#3063](https://github.com/zgeoff/nixie/issues/3063)) ([535fff7](https://github.com/zgeoff/nixie/commit/535fff7f7b0d43a3d52b9ef79649ee354f516c0d))

## [0.210.0](https://github.com/zgeoff/nixie/compare/v0.209.5...v0.210.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **agents:** give agents their own memories, notes and moments ([#3028](https://github.com/zgeoff/nixie/issues/3028))

### Features

* **agents:** give agents their own memories, notes and moments ([#3028](https://github.com/zgeoff/nixie/issues/3028)) ([c3ad4ac](https://github.com/zgeoff/nixie/commit/c3ad4acc34779c2f3c91c92c234d61291382d4c2))

## [0.209.5](https://github.com/zgeoff/nixie/compare/v0.209.4...v0.209.5) (2026-12-30)


### Bug Fixes

* **agent:** report failing turns of every thread in health ([#3023](https://github.com/zgeoff/nixie/issues/3023)) ([070523a](https://github.com/zgeoff/nixie/commit/070523a30114b9cce827933835a504cdfd99bf96))
* **agent:** send an approved result straight after its call ([#3022](https://github.com/zgeoff/nixie/issues/3022)) ([75222d7](https://github.com/zgeoff/nixie/commit/75222d70d05d2dba5f352d618e5647a6d3faa850))
* **backup:** back up while the writes are locked ([#3053](https://github.com/zgeoff/nixie/issues/3053)) ([232301a](https://github.com/zgeoff/nixie/commit/232301a1be7807b50e9761a9ae6ea908b119bdda))
* **calls:** charge nothing for the time that nixie was off ([#3035](https://github.com/zgeoff/nixie/issues/3035)) ([e42a23d](https://github.com/zgeoff/nixie/commit/e42a23d8a8b5e32e2f446dc34cc5807698a72814))
* **conversation:** forget messages kept from an old task ([#3026](https://github.com/zgeoff/nixie/issues/3026)) ([431a9e3](https://github.com/zgeoff/nixie/commit/431a9e3099cc2a7bce6fba55b5bb7685486da2b0))
* **kernel:** stop naming a limit in the resume tool's text ([#2989](https://github.com/zgeoff/nixie/issues/2989)) ([a816bc2](https://github.com/zgeoff/nixie/commit/a816bc2dfb4fa614824bad4f54183ef5f82be8dd))
* **memory:** stop calling your own save a change by others ([#3041](https://github.com/zgeoff/nixie/issues/3041)) ([713aabc](https://github.com/zgeoff/nixie/commit/713aabc238125d0b85c99cf663d7acebd65cfae4))
* **notifications:** open the thread whose agent sent a notice ([#3025](https://github.com/zgeoff/nixie/issues/3025)) ([423881c](https://github.com/zgeoff/nixie/commit/423881cbfcbb4606faffced00c826dea1d90dd7e))
* **web:** keep tool lines in place when a message comes ([#3024](https://github.com/zgeoff/nixie/issues/3024)) ([72cc86b](https://github.com/zgeoff/nixie/commit/72cc86bb5f11475db868963237502f4516c2c9f9))
* **web:** keep what you typed when a page fails to read again ([#3030](https://github.com/zgeoff/nixie/issues/3030)) ([2e743a0](https://github.com/zgeoff/nixie/commit/2e743a0ad63807724f1073ae132723b7a98f76d1))
* **web:** keep your edit of a suggested rule when its card folds ([#3036](https://github.com/zgeoff/nixie/issues/3036)) ([fbdf974](https://github.com/zgeoff/nixie/commit/fbdf9746781ad8c8457459340281e14d8333a5cb))
* **web:** stop naming you as the one who paused nixie ([#3042](https://github.com/zgeoff/nixie/issues/3042)) ([2f7ade9](https://github.com/zgeoff/nixie/commit/2f7ade981a46541609ea5367ada2400ef55ea826))

## [0.209.4](https://github.com/zgeoff/nixie/compare/v0.209.3...v0.209.4) (2026-12-30)


### Bug Fixes

* **page-reader:** read the text around an article ([#3039](https://github.com/zgeoff/nixie/issues/3039)) ([f3bb0fa](https://github.com/zgeoff/nixie/commit/f3bb0fabd94d394eed5d6c19db8afb30f9e51ae5))
* **recordings:** tell the assistant when an answer was cut off ([#3034](https://github.com/zgeoff/nixie/issues/3034)) ([d5d51c8](https://github.com/zgeoff/nixie/commit/d5d51c871a805c577e7a381332b7d7ff31f13d66))
* **screens:** ask again for page data that was never read ([#3033](https://github.com/zgeoff/nixie/issues/3033)) ([bd22763](https://github.com/zgeoff/nixie/commit/bd227635bb2c8c1defbca2819b82d6338d2f760f))
* **screens:** restore the page that an ended page covered ([#3038](https://github.com/zgeoff/nixie/issues/3038)) ([1af9bf0](https://github.com/zgeoff/nixie/commit/1af9bf0f596d0072e0b16659d339cb74fce1e031))
* **skills:** drop reports and tasks from what the assistant reads ([dcd3ec2](https://github.com/zgeoff/nixie/commit/dcd3ec2beacfe1d38ca8adc65a35ed1c05080ff8))
* **skills:** stop telling an agent to write a report ([#3040](https://github.com/zgeoff/nixie/issues/3040)) ([dcd3ec2](https://github.com/zgeoff/nixie/commit/dcd3ec2beacfe1d38ca8adc65a35ed1c05080ff8))

## [0.209.3](https://github.com/zgeoff/nixie/compare/v0.209.2...v0.209.3) (2026-12-30)


### Bug Fixes

* say why any thread waits for its model if you open it late ([#3005](https://github.com/zgeoff/nixie/issues/3005)) ([08eed54](https://github.com/zgeoff/nixie/commit/08eed54560ec8bdf5c7cb024f7974eb114680a93))
* **web:** show memory, moment and place lines on their threads ([#2992](https://github.com/zgeoff/nixie/issues/2992)) ([063712c](https://github.com/zgeoff/nixie/commit/063712c072ba0d30692fcc41e63a4dd5a9af1a9e))

## [0.209.2](https://github.com/zgeoff/nixie/compare/v0.209.1...v0.209.2) (2026-12-30)


### Bug Fixes

* **computer:** leave a captcha alone until its button is pressed ([#3007](https://github.com/zgeoff/nixie/issues/3007)) ([e27dcd8](https://github.com/zgeoff/nixie/commit/e27dcd82bef72ce6caab06cae6cf9919c5bed27e))
* **computer:** read the parts of a page inside shadow roots ([#3017](https://github.com/zgeoff/nixie/issues/3017)) ([0f8a263](https://github.com/zgeoff/nixie/commit/0f8a2632915ddc067e78fd2dce8587783203d717))
* **conversation:** let an agent forget its own call anywhere ([#2996](https://github.com/zgeoff/nixie/issues/2996)) ([7e6a9e1](https://github.com/zgeoff/nixie/commit/7e6a9e13bab161a5a680a6234c35babb78a0e9bc))
* **mail:** read an attachment name that is split into pieces ([#3008](https://github.com/zgeoff/nixie/issues/3008)) ([572d5eb](https://github.com/zgeoff/nixie/commit/572d5eb2e056c70120e9145d385fe49b45d5e919))
* **saved-stores:** list only the event shapes nixie writes ([#2990](https://github.com/zgeoff/nixie/issues/2990)) ([50a0844](https://github.com/zgeoff/nixie/commit/50a0844f03f0c1aa9bc4d487b2d013766b4d2726))
* **screens:** find the browser you last wrote from in any thread ([#3002](https://github.com/zgeoff/nixie/issues/3002)) ([5dc83ee](https://github.com/zgeoff/nixie/commit/5dc83ee047e564456e4b2d1672ba2cde262b4eb3))
* **secrets:** keep long tokens from breaking the scrub ([#3001](https://github.com/zgeoff/nixie/issues/3001)) ([9321f96](https://github.com/zgeoff/nixie/commit/9321f966dece2711deb0a4b8ee01e2b4ba02d6b4))
* **vault:** keep both passwords when nixie can't tell ([#3003](https://github.com/zgeoff/nixie/issues/3003)) ([efc6977](https://github.com/zgeoff/nixie/commit/efc69778c9530ede82d6991bb913e92c55e8a587))
* **web:** drop a forgotten opening message from thread links ([#2995](https://github.com/zgeoff/nixie/issues/2995)) ([b2bf341](https://github.com/zgeoff/nixie/commit/b2bf341921a392012d3ddaa8e7b9196c411fdaa8))
* **web:** offer "Tomorrow evening" once the evening has passed ([#2998](https://github.com/zgeoff/nixie/issues/2998)) ([d51fe0b](https://github.com/zgeoff/nixie/commit/d51fe0b83cdf7388a8a471e81ec8904a1abe8bb4))

## [0.209.1](https://github.com/zgeoff/nixie/compare/v0.209.0...v0.209.1) (2026-12-30)


### Bug Fixes

* **agents:** lift a limit on an agent's accounts, skills or places ([e4e5d68](https://github.com/zgeoff/nixie/commit/e4e5d684828b11d9d5665e348087a71b8b9f38b2))
* **agents:** lift a saved limit on what an agent can use ([#2994](https://github.com/zgeoff/nixie/issues/2994)) ([e4e5d68](https://github.com/zgeoff/nixie/commit/e4e5d684828b11d9d5665e348087a71b8b9f38b2))
* **rules:** count an agent's places when you test a rule ([#2993](https://github.com/zgeoff/nixie/issues/2993)) ([f303a0d](https://github.com/zgeoff/nixie/commit/f303a0d549795619c96b885a3f947296f3002666))

## [0.209.0](https://github.com/zgeoff/nixie/compare/v0.208.0...v0.209.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **memory:** remove pinned memories ([#2982](https://github.com/zgeoff/nixie/issues/2982))

### Features

* **memory:** remove pinned memories ([#2982](https://github.com/zgeoff/nixie/issues/2982)) ([a7ac844](https://github.com/zgeoff/nixie/commit/a7ac844bf3c53c782e0b72d8a548bf9e743910f9))
* **threads:** wake every agent, and keep cut-off replies ([#2980](https://github.com/zgeoff/nixie/issues/2980)) ([acd6e5b](https://github.com/zgeoff/nixie/commit/acd6e5b58a375bf7eb894c549d10063b9ec4bb0d))


### Bug Fixes

* **ci:** pull the docker test image again after a failed pull ([a695803](https://github.com/zgeoff/nixie/commit/a6958036417c9bf61a61831a859cdf4da75617c3))

## [0.208.0](https://github.com/zgeoff/nixie/compare/v0.207.2...v0.208.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **rules:** rules operations take agents and system in place of actors, a condition can no longer read actor, and rules.test takes askedBy in place of actorID.

### Features

* **agent:** reword the default compaction prompt ([#2978](https://github.com/zgeoff/nixie/issues/2978)) ([bc9d110](https://github.com/zgeoff/nixie/commit/bc9d110c14d8c2754ff45794166ed1f0cba8c0ec))
* **rules:** name agents in rules by their agent id ([#2981](https://github.com/zgeoff/nixie/issues/2981)) ([c9467d7](https://github.com/zgeoff/nixie/commit/c9467d7822aaf08788ff9ede4babe5b4797e58c2))


### Bug Fixes

* **kubernetes:** restart nixie when settings change ([#2983](https://github.com/zgeoff/nixie/issues/2983)) ([a796de0](https://github.com/zgeoff/nixie/commit/a796de0734adc8e3ab46afbb133080d1d61deb87))
* **web:** clarify recording recovery and checks ([#2984](https://github.com/zgeoff/nixie/issues/2984)) ([170d607](https://github.com/zgeoff/nixie/commit/170d607b6b4c3f9b003b5d68ec87e8e3101b7f06))
* **web:** support the documented browser baseline ([#2977](https://github.com/zgeoff/nixie/issues/2977)) ([9deec20](https://github.com/zgeoff/nixie/commit/9deec20993e34dcf1c566fa5ef85fd09e979a3c9))

## [0.207.2](https://github.com/zgeoff/nixie/compare/v0.207.1...v0.207.2) (2026-12-30)


### Bug Fixes

* **restore:** reject conflicting backup attachments ([#2966](https://github.com/zgeoff/nixie/issues/2966)) ([3fc1398](https://github.com/zgeoff/nixie/commit/3fc1398c6d45dbd230b50505e76928d27718428e))

## [0.207.1](https://github.com/zgeoff/nixie/compare/v0.207.0...v0.207.1) (2026-12-30)


### Bug Fixes

* **models:** remove unused grants and connection state ([#2968](https://github.com/zgeoff/nixie/issues/2968)) ([45d752f](https://github.com/zgeoff/nixie/commit/45d752fa18b0e89684effc479a4846eb0cc14d18))

## [0.207.0](https://github.com/zgeoff/nixie/compare/v0.206.1...v0.207.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* **nixie:** upgrade existing tasks to threads ([#2932](https://github.com/zgeoff/nixie/issues/2932))
* deliver thread reminders and schedule openings ([#2929](https://github.com/zgeoff/nixie/issues/2929))
* **conversation:** add continuing ordinary threads ([#2924](https://github.com/zgeoff/nixie/issues/2924))
* give agents their own identity and access ([#2923](https://github.com/zgeoff/nixie/issues/2923))

### Features

* **conversation:** add continuing ordinary threads ([#2924](https://github.com/zgeoff/nixie/issues/2924)) ([e0b4602](https://github.com/zgeoff/nixie/commit/e0b46027c3dd2b102362275a5b19919e4906430d))
* deliver thread reminders and schedule openings ([#2929](https://github.com/zgeoff/nixie/issues/2929)) ([a071ee4](https://github.com/zgeoff/nixie/commit/a071ee4484d459dc3a3ef2bb46c5981954a42e94))
* give agents their own identity and access ([#2923](https://github.com/zgeoff/nixie/issues/2923)) ([84dd5eb](https://github.com/zgeoff/nixie/commit/84dd5ebf4df58d5025a4c4ef1fb1245fd17e8f61))
* **nixie:** upgrade existing tasks to threads ([#2932](https://github.com/zgeoff/nixie/issues/2932)) ([1d70ddf](https://github.com/zgeoff/nixie/commit/1d70ddf4643dd754c62261270f7b62071d833bd1))
* preview prompts and inspect model requests ([#2930](https://github.com/zgeoff/nixie/issues/2930)) ([3d216f9](https://github.com/zgeoff/nixie/commit/3d216f94e01fa1bf341a2235452fb7eea9f22030))
* **threads:** let several agents share a thread ([#2931](https://github.com/zgeoff/nixie/issues/2931)) ([a82216c](https://github.com/zgeoff/nixie/commit/a82216cae6402b6899a4d05c7465cf17f3d5245f))
* **web:** make the web app usable on a phone ([#2960](https://github.com/zgeoff/nixie/issues/2960)) ([122961c](https://github.com/zgeoff/nixie/commit/122961c8ab7e0c5e0f042a0ed2c1da8ddc9543c8))


### Bug Fixes

* **packaging:** preserve documentation links in npm packages ([#2967](https://github.com/zgeoff/nixie/issues/2967)) ([c690759](https://github.com/zgeoff/nixie/commit/c690759cedf9bbdd5e1aa005f37178d6ad4d7dd0))
* **threads:** keep each agent's transcript when members change ([#2963](https://github.com/zgeoff/nixie/issues/2963)) ([0ec69ca](https://github.com/zgeoff/nixie/commit/0ec69cab9ea94d6e2ab9c8139443307e81defdde))

## [0.206.1](https://github.com/zgeoff/nixie/compare/v0.206.0...v0.206.1) (2026-12-30)


### Bug Fixes

* **deps:** lock minimatch past its moderate advisory ([2b11fdb](https://github.com/zgeoff/nixie/commit/2b11fdb517a7fb8132c9b36d7454713abd0d936f))

## [0.206.0](https://github.com/zgeoff/nixie/compare/v0.205.0...v0.206.0) (2026-12-30)


### Features

* **preview:** send model requests straight to the model api ([#2961](https://github.com/zgeoff/nixie/issues/2961)) ([bbb8d3e](https://github.com/zgeoff/nixie/commit/bbb8d3e86f31d5399667c2d986f88d8ad72cd7e4))

## [0.205.0](https://github.com/zgeoff/nixie/compare/v0.204.1...v0.205.0) (2026-12-30)


### ⚠ BREAKING CHANGES

* an upgrade no longer copies the store beside itself or checks for room first. Run nixie backup before you upgrade, and restore it to go back when the earlier release refuses the store. The kernel's openInstallation no longer takes beforeUpgrade or endUpgrade, and the no-room refusal and UpgradeRefusal type are gone. Folders named nixie.db.schema-<n> that earlier releases left are no longer read or removed.

### Features

* stop copying the store before an upgrade ([#2962](https://github.com/zgeoff/nixie/issues/2962)) ([5ccf3d8](https://github.com/zgeoff/nixie/commit/5ccf3d8420862a0f73e6084e87d3b001807ab2e3))

## [0.204.1](https://github.com/zgeoff/nixie/compare/v0.204.0...v0.204.1) (2026-12-29)


### Bug Fixes

* **agent:** frame idle turns as heartbeats ([#2954](https://github.com/zgeoff/nixie/issues/2954)) ([9a92062](https://github.com/zgeoff/nixie/commit/9a92062ee04d034be289308938e5446d8e368558))

## [0.204.0](https://github.com/zgeoff/nixie/compare/v0.203.0...v0.204.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* extend calls, tool servers, scripts and screens

### Features

* extend calls, tool servers, scripts and screens ([543b787](https://github.com/zgeoff/nixie/commit/543b787eb885be5021ee8f34095606ab593f35a5))


### Bug Fixes

* address backup and audit findings ([#2956](https://github.com/zgeoff/nixie/issues/2956)) ([cc87831](https://github.com/zgeoff/nixie/commit/cc87831be312ef603571d11dc93bceec9353ae0b))

## [0.203.0](https://github.com/zgeoff/nixie/compare/v0.202.1...v0.203.0) (2026-12-29)


### Features

* **wallet:** settle payments and select checkout fields ([6db3cbc](https://github.com/zgeoff/nixie/commit/6db3cbcbc8a1191e95992f54e33bb122cd557e82))

## [0.202.1](https://github.com/zgeoff/nixie/compare/v0.202.0...v0.202.1) (2026-12-29)


### Bug Fixes

* address backup and client audit findings ([#2948](https://github.com/zgeoff/nixie/issues/2948)) ([3c6cba9](https://github.com/zgeoff/nixie/commit/3c6cba9ba7dac3f6ebea56adf8ee126fad7ef671))
* correct notebook search and audit checks ([#2949](https://github.com/zgeoff/nixie/issues/2949)) ([c43651c](https://github.com/zgeoff/nixie/commit/c43651cd41d10c89599792a20ecb2bce979dd0f9))

## [0.202.0](https://github.com/zgeoff/nixie/compare/v0.201.0...v0.202.0) (2026-12-29)


### Features

* **google:** edit documents and spreadsheets in place ([cb4b69f](https://github.com/zgeoff/nixie/commit/cb4b69f481f7f92813b93b066f3ac6523bc839fc))

## [0.201.0](https://github.com/zgeoff/nixie/compare/v0.200.0...v0.201.0) (2026-12-29)


### Features

* **computer:** open links and act on web pages ([67ad03e](https://github.com/zgeoff/nixie/commit/67ad03e0153d55dfd20fe86f0173ec19a8c163a6))

## [0.200.0](https://github.com/zgeoff/nixie/compare/v0.199.0...v0.200.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* Ordinary restores require every attachment in the backup. Only verified, marked local copies use upgrade restore behavior.

### Features

* **assistant:** trust skills and share note access ([3d66f68](https://github.com/zgeoff/nixie/commit/3d66f687ed0833a5ddd430bbcd9333141fd47778))


### Bug Fixes

* refresh silent notices and remove unused interfaces ([#2941](https://github.com/zgeoff/nixie/issues/2941)) ([9703f72](https://github.com/zgeoff/nixie/commit/9703f725e2ed69d6cb8ae86ec00e14adae1eb232))
* require complete attachments for ordinary restores ([#2939](https://github.com/zgeoff/nixie/issues/2939)) ([81f42dc](https://github.com/zgeoff/nixie/commit/81f42dc0c7dbe98fe10df0110f6e4b4800255ffa))
* **rules:** read installed tools once per grant check ([#2940](https://github.com/zgeoff/nixie/issues/2940)) ([776d594](https://github.com/zgeoff/nixie/commit/776d594183f374bedd485f8c8243042ae87f193f))

## [0.199.0](https://github.com/zgeoff/nixie/compare/v0.198.0...v0.199.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **tools:** use `notebook.read` in place of `notebook.open-private` and `kernel.questions` in place of `tasks.questions`.

### Features

* **tools:** share the assistant's tools across chat, tasks and calls. On existing installations, approve the proposed `allow-everyday-actions` rule once to use the new defaults. ([shared tools change](https://github.com/zgeoff/nixie/pull/2933))
* **web:** offer device permissions on first open ([#2934](https://github.com/zgeoff/nixie/issues/2934)) ([85cbef4](https://github.com/zgeoff/nixie/commit/85cbef4a35615a7cc683627100d99bdd07b273e1))

## [0.198.0](https://github.com/zgeoff/nixie/compare/v0.197.0...v0.198.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* **rules:** honour the rules you approve

### Features

* **rules:** honour the rules you approve ([2b7648c](https://github.com/zgeoff/nixie/commit/2b7648cc9492178f73d350274d18cbf65ac6faea))

## [0.197.0](https://github.com/zgeoff/nixie/compare/v0.196.0...v0.197.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* Remove custom model server and file sign-in settings from deployment config. Connect a supported provider on the Models page.

### Code Refactoring

* remove custom model servers and file sign-in ([#2922](https://github.com/zgeoff/nixie/issues/2922)) ([4ccd87c](https://github.com/zgeoff/nixie/commit/4ccd87c51ec4c554748154658eb3a611a5052c3a))

## [0.196.0](https://github.com/zgeoff/nixie/compare/v0.195.3...v0.196.0) (2026-12-29)


### ⚠ BREAKING CHANGES

* re-save search keys for paths ending in a slash ([#2908](https://github.com/zgeoff/nixie/issues/2908))

### Features

* show questions, reminders and messages in phone notices ([#2918](https://github.com/zgeoff/nixie/issues/2918)) ([c70ebe1](https://github.com/zgeoff/nixie/commit/c70ebe1abb32fe4309421bc38a697868b44d6c5d))


### Bug Fixes

* **agent:** run tool calls while summarizing conversations ([#2920](https://github.com/zgeoff/nixie/issues/2920)) ([5440787](https://github.com/zgeoff/nixie/commit/54407875f867aac4dc79597d9868685d6c72e8bd))
* correct memory paging and verification checks ([#2921](https://github.com/zgeoff/nixie/issues/2921)) ([0676627](https://github.com/zgeoff/nixie/commit/0676627ae41e1173ac9c947be67d1d5ecfde166a))
* re-save search keys for paths ending in a slash ([#2908](https://github.com/zgeoff/nixie/issues/2908)) ([25a84c9](https://github.com/zgeoff/nixie/commit/25a84c92b681145b81527f3435d9fc4606f6b19f))

## [0.195.3](https://github.com/zgeoff/nixie/compare/v0.195.2...v0.195.3) (2026-12-29)


### Bug Fixes

* match the starter text rule to phone numbers alone ([#2912](https://github.com/zgeoff/nixie/issues/2912)) ([e8500e8](https://github.com/zgeoff/nixie/commit/e8500e8de686d0ff1b304b825f55b98f0d19defc))

## [0.195.2](https://github.com/zgeoff/nixie/compare/v0.195.1...v0.195.2) (2026-12-28)


### Bug Fixes

* warn on text deletion and isolate restore checks ([#2906](https://github.com/zgeoff/nixie/issues/2906)) ([9e295ad](https://github.com/zgeoff/nixie/commit/9e295ad15dc4a029f819ba534d73476efecdfb87))

## [0.195.1](https://github.com/zgeoff/nixie/compare/v0.195.0...v0.195.1) (2026-12-28)


### Bug Fixes

* open notification links in a tab the worker controls ([#2904](https://github.com/zgeoff/nixie/issues/2904)) ([2e620c8](https://github.com/zgeoff/nixie/commit/2e620c89cf2b1a689369b9895cb8e2f222f393d4))

## [0.195.0](https://github.com/zgeoff/nixie/compare/v0.194.2...v0.195.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* leave backup schedules to the deployment, narrow forget

### Features

* leave backup schedules to the deployment, narrow forget ([5865938](https://github.com/zgeoff/nixie/commit/586593813c5fc397907ac680c624e74ab8da5e75))


### Bug Fixes

* send recordings with the right type in verification ([#2902](https://github.com/zgeoff/nixie/issues/2902)) ([62b7860](https://github.com/zgeoff/nixie/commit/62b7860e51c06536a4b2facec99fda0c32dadb19))

## [0.194.2](https://github.com/zgeoff/nixie/compare/v0.194.1...v0.194.2) (2026-12-28)


### Bug Fixes

* keep saved image prices out of profile edits ([#2895](https://github.com/zgeoff/nixie/issues/2895)) ([1247538](https://github.com/zgeoff/nixie/commit/124753898471f723d9ba152988603a9a2e604958))
* show each cancelled approval once in chat history ([#2897](https://github.com/zgeoff/nixie/issues/2897)) ([bd8504a](https://github.com/zgeoff/nixie/commit/bd8504a6ae21f0af64a5d342bc9b4b3ad6007b51))

## [0.194.1](https://github.com/zgeoff/nixie/compare/v0.194.0...v0.194.1) (2026-12-28)


### Bug Fixes

* compare releases against the last shipped commit ([#2893](https://github.com/zgeoff/nixie/issues/2893)) ([36f0e3a](https://github.com/zgeoff/nixie/commit/36f0e3ae06d73262c2001870ab6215e04c7f57c4))

## [0.194.0](https://github.com/zgeoff/nixie/compare/v0.193.0...v0.194.0) (2026-12-28)


### Features

* **preview:** start previews with a test persona ([#2887](https://github.com/zgeoff/nixie/issues/2887)) ([7d02e38](https://github.com/zgeoff/nixie/commit/7d02e38e8aeaed665cc66a89744cd31ac2aaa5ed))


### Bug Fixes

* accept voice memos with alternate browser media types ([#2892](https://github.com/zgeoff/nixie/issues/2892)) ([c90377f](https://github.com/zgeoff/nixie/commit/c90377f74eb7c93235fa4abde7c33a6bd03b169e))
* reject obsolete preview inputs and trim unused tests ([#2888](https://github.com/zgeoff/nixie/issues/2888)) ([4ed882b](https://github.com/zgeoff/nixie/commit/4ed882bdbc6c37d5435fae3bcfab00d5bdb917cd))

## [0.193.0](https://github.com/zgeoff/nixie/compare/v0.192.0...v0.193.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* drop unused model, search and host fields ([#2885](https://github.com/zgeoff/nixie/issues/2885))

### Code Refactoring

* drop unused model, search and host fields ([#2885](https://github.com/zgeoff/nixie/issues/2885)) ([aeb939e](https://github.com/zgeoff/nixie/commit/aeb939e0118422971ea85e53f749599659aaa347))

## [0.192.0](https://github.com/zgeoff/nixie/compare/v0.191.0...v0.192.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* require task memory to open kept moments ([#2882](https://github.com/zgeoff/nixie/issues/2882))

### Bug Fixes

* require task memory to open kept moments ([#2882](https://github.com/zgeoff/nixie/issues/2882)) ([4e4844e](https://github.com/zgeoff/nixie/commit/4e4844e3e5ec701bad87c87e183706024fe99bd3))

## [0.191.0](https://github.com/zgeoff/nixie/compare/v0.190.0...v0.191.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* isolate trial restores and keep form retries idempotent ([#2877](https://github.com/zgeoff/nixie/issues/2877))

### Bug Fixes

* isolate trial restores and keep form retries idempotent ([#2877](https://github.com/zgeoff/nixie/issues/2877)) ([95f4e3a](https://github.com/zgeoff/nixie/commit/95f4e3a8582a889e7eee1a2541d6ac4752e70221))

## [0.190.0](https://github.com/zgeoff/nixie/compare/v0.189.3...v0.190.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* align reminder approvals and reject unreachable probes ([#2874](https://github.com/zgeoff/nixie/issues/2874))
* protect deployed paths and recover posts safely ([#2870](https://github.com/zgeoff/nixie/issues/2870))
* keep task approvals current and reject duplicate settings ([#2867](https://github.com/zgeoff/nixie/issues/2867))

### Bug Fixes

* align reminder approvals and reject unreachable probes ([#2874](https://github.com/zgeoff/nixie/issues/2874)) ([4d24603](https://github.com/zgeoff/nixie/commit/4d24603796f41d21864b5c83ec3a58c7ee7d246f))
* keep task approvals current and reject duplicate settings ([#2867](https://github.com/zgeoff/nixie/issues/2867)) ([e6fc01e](https://github.com/zgeoff/nixie/commit/e6fc01e8f9fd6107d3ded9cbb16df891ff878940))
* protect deployed paths and recover posts safely ([#2870](https://github.com/zgeoff/nixie/issues/2870)) ([46c3d93](https://github.com/zgeoff/nixie/commit/46c3d93735a6dc5e3bae9ff58010223b6959bab8))

## [0.189.3](https://github.com/zgeoff/nixie/compare/v0.189.2...v0.189.3) (2026-12-28)


### Bug Fixes

* **deploy:** use disk for sqlite temporary journals ([#2865](https://github.com/zgeoff/nixie/issues/2865)) ([8ddb649](https://github.com/zgeoff/nixie/commit/8ddb649b56464f54cb979ed7b128803d5dc0e9f0))

## [0.189.2](https://github.com/zgeoff/nixie/compare/v0.189.1...v0.189.2) (2026-12-28)


### Bug Fixes

* preserve approvals, scheduled skips and message state ([#2863](https://github.com/zgeoff/nixie/issues/2863)) ([3a5970d](https://github.com/zgeoff/nixie/commit/3a5970dd13bbf2cd6b123e7992974ecde2c19416))

## [0.189.1](https://github.com/zgeoff/nixie/compare/v0.189.0...v0.189.1) (2026-12-28)


### Bug Fixes

* enforce current task grants and verify imported history ([#2860](https://github.com/zgeoff/nixie/issues/2860)) ([c34078f](https://github.com/zgeoff/nixie/commit/c34078f2584eff6618951005af0f190708e5c48d))

## [0.189.0](https://github.com/zgeoff/nixie/compare/v0.188.0...v0.189.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* retire v1 machinery and restore client and preview checks ([#2857](https://github.com/zgeoff/nixie/issues/2857))
* limit forgetting to the selected item ([#2846](https://github.com/zgeoff/nixie/issues/2846))
* retire migration code from installation and tests ([#2847](https://github.com/zgeoff/nixie/issues/2847))

### Bug Fixes

* **agent:** recover from failed summaries and capped replies ([#2840](https://github.com/zgeoff/nixie/issues/2840)) ([e7b00de](https://github.com/zgeoff/nixie/commit/e7b00defa0c131da72d416bfb4c55472d823da81))
* keep the disabled browser features in step with playwright ([4285a69](https://github.com/zgeoff/nixie/commit/4285a69e99b53f34e57d5bc6136a00ada64224bf))
* limit forgetting to the selected item ([#2846](https://github.com/zgeoff/nixie/issues/2846)) ([7511e0c](https://github.com/zgeoff/nixie/commit/7511e0c8407d96fa85380ab33c0649aea5685cf0))
* retire v1 machinery and restore client and preview checks ([#2857](https://github.com/zgeoff/nixie/issues/2857)) ([5b0660d](https://github.com/zgeoff/nixie/commit/5b0660d0d7975b936097bbdfd285530ecf15a02e))


### Code Refactoring

* retire migration code from installation and tests ([#2847](https://github.com/zgeoff/nixie/issues/2847)) ([8f03ee4](https://github.com/zgeoff/nixie/commit/8f03ee47da449fae18fef7dcd56653fd655bc9f8))

## [0.188.0](https://github.com/zgeoff/nixie/compare/v0.187.2...v0.188.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* retire the migration and transcript comparison ([#2842](https://github.com/zgeoff/nixie/issues/2842))
* forget only the selected item ([#2830](https://github.com/zgeoff/nixie/issues/2830))

### Features

* forget only the selected item ([#2830](https://github.com/zgeoff/nixie/issues/2830)) ([1a989ad](https://github.com/zgeoff/nixie/commit/1a989adcd336d74e6c096a8c807905816f8f7d11))


### Bug Fixes

* limit refreshes after forgetting an item ([#2841](https://github.com/zgeoff/nixie/issues/2841)) ([1cf6457](https://github.com/zgeoff/nixie/commit/1cf64571950993e620b005c0471d00381b207f16))


### Code Refactoring

* retire the migration and transcript comparison ([#2842](https://github.com/zgeoff/nixie/issues/2842)) ([b70750a](https://github.com/zgeoff/nixie/commit/b70750a0370ddbae90a23d9885a973ffc8291cea))

## [0.187.2](https://github.com/zgeoff/nixie/compare/v0.187.1...v0.187.2) (2026-12-28)


### Performance Improvements

* **rules:** skip unused lookups for rules and offers ([#2831](https://github.com/zgeoff/nixie/issues/2831)) ([6ab55c6](https://github.com/zgeoff/nixie/commit/6ab55c6f18d30d93fb6053119c1257a3cec84a9c))

## [0.187.1](https://github.com/zgeoff/nixie/compare/v0.187.0...v0.187.1) (2026-12-27)


### Bug Fixes

* isolate timer retries and bound context and page reads ([#2826](https://github.com/zgeoff/nixie/issues/2826)) ([0b288fa](https://github.com/zgeoff/nixie/commit/0b288fae0daedd2c85e273b9834c867370ec8730))

## [0.187.0](https://github.com/zgeoff/nixie/compare/v0.186.1...v0.187.0) (2026-12-27)


### Features

* **images:** add venice and a searchable model picker ([#2817](https://github.com/zgeoff/nixie/issues/2817)) ([00bf715](https://github.com/zgeoff/nixie/commit/00bf715a96cef95a1a4e1ca48e88716127b6e891))


### Bug Fixes

* **chat:** keep streamed replies visible until saved ([#2820](https://github.com/zgeoff/nixie/issues/2820)) ([e977255](https://github.com/zgeoff/nixie/commit/e977255e608195bd9a27e675d9127a8a73389942))
* **computer:** interrupt browser opens on takeover ([#2819](https://github.com/zgeoff/nixie/issues/2819)) ([0890c1a](https://github.com/zgeoff/nixie/commit/0890c1aad5a0fc4020c6fe0e1b289778e7c48853))
* **computer:** report a stop when an aborted open closes its tab ([#2822](https://github.com/zgeoff/nixie/issues/2822)) ([f7313d1](https://github.com/zgeoff/nixie/commit/f7313d15737bb0ea9487168d37d5a9d243ab01d8))
* **web:** keep background tabs live ([#2818](https://github.com/zgeoff/nixie/issues/2818)) ([ef897f7](https://github.com/zgeoff/nixie/commit/ef897f7f8008db43275828e17439860342a59df8))

## [0.186.1](https://github.com/zgeoff/nixie/compare/v0.186.0...v0.186.1) (2026-12-27)


### Bug Fixes

* **computer:** keep tabs when the last viewer leaves ([#2811](https://github.com/zgeoff/nixie/issues/2811)) ([d8d1f6d](https://github.com/zgeoff/nixie/commit/d8d1f6df4e6f172c541ed53e22f274786697c8b7))
* **computer:** limit parallel scans and retry dropped verdicts ([#2809](https://github.com/zgeoff/nixie/issues/2809)) ([01d1383](https://github.com/zgeoff/nixie/commit/01d13834447efbda28d9d9a0eed8e3c22cd7b572))
* **web:** batch live refreshes for conversations and tasks ([#2810](https://github.com/zgeoff/nixie/issues/2810)) ([e7cf9c7](https://github.com/zgeoff/nixie/commit/e7cf9c7cb1af5e1bb1726b06ba7deceae5d48316))

## [0.186.0](https://github.com/zgeoff/nixie/compare/v0.185.2...v0.186.0) (2026-12-27)


### ⚠ BREAKING CHANGES

* **migration:** retire the one-time v1 importer ([#2807](https://github.com/zgeoff/nixie/issues/2807))

### Code Refactoring

* **migration:** retire the one-time v1 importer ([#2807](https://github.com/zgeoff/nixie/issues/2807)) ([fff4884](https://github.com/zgeoff/nixie/commit/fff488486611fd26345f4a66408abcc8d6a5cf15))

## [0.185.2](https://github.com/zgeoff/nixie/compare/v0.185.1...v0.185.2) (2026-12-27)


### Bug Fixes

* **nixie:** release abort listeners in test clocks ([#2797](https://github.com/zgeoff/nixie/issues/2797)) ([6541e35](https://github.com/zgeoff/nixie/commit/6541e359497b503c59e7d48888707e4f346f9eca))

## [0.185.1](https://github.com/zgeoff/nixie/compare/v0.185.0...v0.185.1) (2026-12-27)


### Bug Fixes

* fit the code and screen rendering images on sandbox disks ([#2791](https://github.com/zgeoff/nixie/issues/2791)) ([f00836b](https://github.com/zgeoff/nixie/commit/f00836bc252d4332f0e1a5c44a7def7fd0aaef77))
* **scripts:** explain how to attach pictures to execute results ([#2792](https://github.com/zgeoff/nixie/issues/2792)) ([8f227b9](https://github.com/zgeoff/nixie/commit/8f227b996e548a71e3dbb1b4fb50025c664f5d82))
* **secrets:** keep activity on verified same-account sign-in ([#2793](https://github.com/zgeoff/nixie/issues/2793)) ([181117c](https://github.com/zgeoff/nixie/commit/181117c6bbcc30c2112b16bcce83894bd8c94304))
* **skills:** count instructions a script returns to the model ([#2794](https://github.com/zgeoff/nixie/issues/2794)) ([22b346d](https://github.com/zgeoff/nixie/commit/22b346d690e46efbc15559789964bc7d44557bcd))

## [0.185.0](https://github.com/zgeoff/nixie/compare/v0.184.1...v0.185.0) (2026-12-26)


### ⚠ BREAKING CHANGES

* transition nixie to v2

### Features

* transition nixie to v2 ([44bbddd](https://github.com/zgeoff/nixie/commit/44bbddd0b768f59761986c8490cf972aa5cf64b9))

## [0.184.1](https://github.com/zgeoff/nixie/compare/v0.184.0...v0.184.1) (2026-12-26)


### Bug Fixes

* **deps:** keep the stickybeak cli release age exception ([#2747](https://github.com/zgeoff/nixie/issues/2747)) ([621487f](https://github.com/zgeoff/nixie/commit/621487f2db8a84fd6d3f8d9b24a23d3eff75f40d))

## [0.184.0](https://github.com/zgeoff/nixie/compare/v0.183.1...v0.184.0) (2026-12-25)


### Features

* **preview:** run previews on the new preview service ([#2690](https://github.com/zgeoff/nixie/issues/2690)) ([2656385](https://github.com/zgeoff/nixie/commit/26563852600e2ae761a648563ac0ae421a36f0da))

## [0.183.1](https://github.com/zgeoff/nixie/compare/v0.183.0...v0.183.1) (2026-12-24)


### Bug Fixes

* **server:** stop cutting off slow calls after 10 seconds ([#2552](https://github.com/zgeoff/nixie/issues/2552)) ([be96fc8](https://github.com/zgeoff/nixie/commit/be96fc8bdab818e9d00f94d331f0dae84391b6d6))

## [0.183.0](https://github.com/zgeoff/nixie/compare/v0.182.4...v0.183.0) (2026-12-24)


### Features

* **sandbox:** call impd by its 9.0.0 names ([#2348](https://github.com/zgeoff/nixie/issues/2348)) ([d18e4b6](https://github.com/zgeoff/nixie/commit/d18e4b6f8e58cd68bf6d4ec2072fe68bb7c67e94))

## [0.182.4](https://github.com/zgeoff/nixie/compare/v0.182.3...v0.182.4) (2026-12-24)


### Bug Fixes

* **deps:** update weekly updates ([#2245](https://github.com/zgeoff/nixie/issues/2245)) ([eece69f](https://github.com/zgeoff/nixie/commit/eece69fa544a3e92d002b01ae2ba12f5adb5d1e9))

## [0.182.3](https://github.com/zgeoff/nixie/compare/v0.182.2...v0.182.3) (2026-12-24)


### Bug Fixes

* **computer:** end a desktop that outlived its connection ([#2484](https://github.com/zgeoff/nixie/issues/2484)) ([efc8709](https://github.com/zgeoff/nixie/commit/efc87091fa3fb195373fa95f60a34cddfa8163d3))

## [0.182.2](https://github.com/zgeoff/nixie/compare/v0.182.1...v0.182.2) (2026-12-23)


### Bug Fixes

* **memory:** cap the encoder at two threads ([#2401](https://github.com/zgeoff/nixie/issues/2401)) ([c7c20fb](https://github.com/zgeoff/nixie/commit/c7c20fb9c907daff82f741af08a091208db7ed0e))
* **sandbox:** restart a sandbox that failed to boot ([#2402](https://github.com/zgeoff/nixie/issues/2402)) ([5859e83](https://github.com/zgeoff/nixie/commit/5859e836ddd9139ef5a8a0ad1a2388e7d8fad0aa))

## [0.182.1](https://github.com/zgeoff/nixie/compare/v0.182.0...v0.182.1) (2026-12-23)


### Bug Fixes

* **computer:** copy a file with a raw byte name on any dd ([#2357](https://github.com/zgeoff/nixie/issues/2357)) ([cfb2dce](https://github.com/zgeoff/nixie/commit/cfb2dce4886cc37ff424fdd0037f9efd05864ca3))
* **computer:** copy a large file whose name is not utf-8 on any dd ([cfb2dce](https://github.com/zgeoff/nixie/commit/cfb2dce4886cc37ff424fdd0037f9efd05864ca3))

## [0.182.0](https://github.com/zgeoff/nixie/compare/v0.181.0...v0.182.0) (2026-12-23)


### Features

* **computer:** move to a new image faster and show the move ([#2345](https://github.com/zgeoff/nixie/issues/2345)) ([2d0f1f8](https://github.com/zgeoff/nixie/commit/2d0f1f8a4a8fac05ac2beb03ae414cc0babb6765))


### Bug Fixes

* **approvals:** run an approved photo draw in the asking turn ([#2346](https://github.com/zgeoff/nixie/issues/2346)) ([5eb1abe](https://github.com/zgeoff/nixie/commit/5eb1abe1b3e1059cde09c74376c00b64edc20b25))

## [0.181.0](https://github.com/zgeoff/nixie/compare/v0.180.1...v0.181.0) (2026-12-23)


### ⚠ BREAKING CHANGES

* **conversation:** remove the company switch and its data ([#2070](https://github.com/zgeoff/nixie/issues/2070))

### Features

* **conversation:** remove the company switch and its data ([#2070](https://github.com/zgeoff/nixie/issues/2070)) ([0cc4fed](https://github.com/zgeoff/nixie/commit/0cc4fede15ab4b5d40a30ef31b01aebc5143fe40))


### Bug Fixes

* **deps:** update @zgeoff/mcp-auth and release-please ([#2331](https://github.com/zgeoff/nixie/issues/2331)) ([91ab7df](https://github.com/zgeoff/nixie/commit/91ab7dfa37e4ad07bf72e19b688310d19b2e8e4a))
* **tools:** build conversation groups from the opening tool list ([#2071](https://github.com/zgeoff/nixie/issues/2071)) ([5f37383](https://github.com/zgeoff/nixie/commit/5f373834346c82aebbbe9c2f604dd7f35a22a72b))

## [0.180.1](https://github.com/zgeoff/nixie/compare/v0.180.0...v0.180.1) (2026-12-22)


### Bug Fixes

* **images:** keep pictures whole when a card code matches by chance ([612420e](https://github.com/zgeoff/nixie/commit/612420ea744c5eb386992ee25f875d67430d45f0))
* **images:** keep pictures whole when they match a card code ([#2278](https://github.com/zgeoff/nixie/issues/2278)) ([612420e](https://github.com/zgeoff/nixie/commit/612420ea744c5eb386992ee25f875d67430d45f0))

## [0.180.0](https://github.com/zgeoff/nixie/compare/v0.179.3...v0.180.0) (2026-12-22)


### Features

* **images:** let the assistant enlarge part of a picture ([#2267](https://github.com/zgeoff/nixie/issues/2267)) ([46b9fa3](https://github.com/zgeoff/nixie/commit/46b9fa30341e71dc4f6326bd35809f3c6db0619a))

## [0.179.3](https://github.com/zgeoff/nixie/compare/v0.179.2...v0.179.3) (2026-12-22)


### Bug Fixes

* **deps:** update pi-ai to 1.11.0 for claude opus 5.6 ([#2265](https://github.com/zgeoff/nixie/issues/2265)) ([bb06bec](https://github.com/zgeoff/nixie/commit/bb06bec7ba33858836f0dcc4274a0d0dfec07dc0))

## [0.179.2](https://github.com/zgeoff/nixie/compare/v0.179.1...v0.179.2) (2026-12-17)


### Bug Fixes

* **sessions:** name a memory kill in the loop step error ([#2187](https://github.com/zgeoff/nixie/issues/2187)) ([d977d02](https://github.com/zgeoff/nixie/commit/d977d02dbb68df3a8e3db7217ea7142528cb2572))

## [0.179.1](https://github.com/zgeoff/nixie/compare/v0.179.0...v0.179.1) (2026-12-17)


### Bug Fixes

* **tasks:** say that a kept task stays open after its report ([#2186](https://github.com/zgeoff/nixie/issues/2186)) ([4c51887](https://github.com/zgeoff/nixie/commit/4c51887803e14bbb006aba0ef5c5f042ad0c7edc))

## [0.179.0](https://github.com/zgeoff/nixie/compare/v0.178.1...v0.179.0) (2026-12-16)


### Features

* **computer:** keep browser prompts off the page ([#2149](https://github.com/zgeoff/nixie/issues/2149)) ([47e72bf](https://github.com/zgeoff/nixie/commit/47e72bf4796e05205413875a752b34d55bcced77))
* **credentials:** name a host-held model secret after its credential ([#2133](https://github.com/zgeoff/nixie/issues/2133)) ([bf679ce](https://github.com/zgeoff/nixie/commit/bf679ce36d3dfe02219488b69c5d5e4009013b83))


### Bug Fixes

* **computer:** stop the browser offering to restore pages ([#2148](https://github.com/zgeoff/nixie/issues/2148)) ([3a4de21](https://github.com/zgeoff/nixie/commit/3a4de2143f98915f5842ce1f06513e5360e2658e))
* pass the clock, fetch and spawn in from each app's entry file ([#2141](https://github.com/zgeoff/nixie/issues/2141)) ([c9fe657](https://github.com/zgeoff/nixie/commit/c9fe657789811d9d6a8d60a7f2012bf88e6e7d65))
* **wallet:** stop a page redraw from cancelling a card payment ([#2150](https://github.com/zgeoff/nixie/issues/2150)) ([9378379](https://github.com/zgeoff/nixie/commit/9378379c831265d57943dbc196f83f0151c5eff3))

## [0.178.1](https://github.com/zgeoff/nixie/compare/v0.178.0...v0.178.1) (2026-12-16)


### Bug Fixes

* **web:** give the web client its clock from the entry ([#2137](https://github.com/zgeoff/nixie/issues/2137)) ([e089a1d](https://github.com/zgeoff/nixie/commit/e089a1ddc0f75ebd2cf3e1293753dfc983225b94))

## [0.178.0](https://github.com/zgeoff/nixie/compare/v0.177.0...v0.178.0) (2026-12-15)


### Features

* **computer:** solve captcha widgets through capsolver ([#2130](https://github.com/zgeoff/nixie/issues/2130)) ([e64cfea](https://github.com/zgeoff/nixie/commit/e64cfeaee5922dd5f664ce22a18b8fcc2155e584))

## [0.177.0](https://github.com/zgeoff/nixie/compare/v0.176.0...v0.177.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **sessions:** summarise in the live conversation, rebuild on overflow ([#2106](https://github.com/zgeoff/nixie/issues/2106))

### Bug Fixes

* **server:** make the health check finish within its timeout ([#2129](https://github.com/zgeoff/nixie/issues/2129)) ([e35ec07](https://github.com/zgeoff/nixie/commit/e35ec07fc4ac5e927975a44c7185b6e68d0559ac))
* **sessions:** summarise in the live conversation, rebuild on overflow ([#2106](https://github.com/zgeoff/nixie/issues/2106)) ([1b09b31](https://github.com/zgeoff/nixie/commit/1b09b31c76845c39c7c8e1cd533c01f691a7fe0f))

## [0.176.0](https://github.com/zgeoff/nixie/compare/v0.175.0...v0.176.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **chat:** show an optional activity line during tool use ([#2115](https://github.com/zgeoff/nixie/issues/2115))

### Features

* **chat:** show an optional activity line during tool use ([#2115](https://github.com/zgeoff/nixie/issues/2115)) ([4793e41](https://github.com/zgeoff/nixie/commit/4793e413a3e2eb1a47e72e6c44d8225190ad90aa))
* **computer:** set the browser's locale and hide its automation flag ([#2124](https://github.com/zgeoff/nixie/issues/2124)) ([a66a773](https://github.com/zgeoff/nixie/commit/a66a7733bc7e9470b544a57c6037feb85ca380d2))

## [0.175.0](https://github.com/zgeoff/nixie/compare/v0.174.3...v0.175.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* **policy:** remove the read and act levels of places ([#2113](https://github.com/zgeoff/nixie/issues/2113))

### Features

* **policy:** remove the read and act levels of places ([#2113](https://github.com/zgeoff/nixie/issues/2113)) ([27f83a6](https://github.com/zgeoff/nixie/commit/27f83a65c8eaebaac244ab02a58467141e853ce5))


### Bug Fixes

* **api:** return only the requested task when a job is withdrawn ([#2116](https://github.com/zgeoff/nixie/issues/2116)) ([858c1cf](https://github.com/zgeoff/nixie/commit/858c1cf67811597eb351810cc42e931fb3ccca67))


### Performance Improvements

* **api:** batch proposal lookups during live replay ([#2118](https://github.com/zgeoff/nixie/issues/2118)) ([013467b](https://github.com/zgeoff/nixie/commit/013467bb81ce29344d2a8ccebe36bb629e12d324))
* **api:** count only the records in a thread page ([#2111](https://github.com/zgeoff/nixie/issues/2111)) ([f09b1fe](https://github.com/zgeoff/nixie/commit/f09b1fea8edb717e2a8d9b0870be62e6dec53bea))
* **api:** read only the task profiles named in messages ([#2114](https://github.com/zgeoff/nixie/issues/2114)) ([69593cb](https://github.com/zgeoff/nixie/commit/69593cb61e3ecbcca3c2cca0847c0d3e90af1418))
* **memory:** count recall usage without rescanning every call ([#2119](https://github.com/zgeoff/nixie/issues/2119)) ([4788896](https://github.com/zgeoff/nixie/commit/4788896b435c6e26e27b99769b90f91235176870))
* **memory:** read recalled versions in batches ([#2117](https://github.com/zgeoff/nixie/issues/2117)) ([f3c1586](https://github.com/zgeoff/nixie/commit/f3c1586c86232e6c1eae80d08e3013dadbb52925))
* **memory:** read saved dates directly from creation records ([#2123](https://github.com/zgeoff/nixie/issues/2123)) ([5b6f57b](https://github.com/zgeoff/nixie/commit/5b6f57b6c9e61db68bb5d9acf225100968cd1ddc))
* **tasks:** batch runner and mark reads for task lists ([#2110](https://github.com/zgeoff/nixie/issues/2110)) ([3cbeb4d](https://github.com/zgeoff/nixie/commit/3cbeb4d05aced52794f61e719dcc809402594fe0))
* **tasks:** limit ended run lookups to the tasks on the page ([#2120](https://github.com/zgeoff/nixie/issues/2120)) ([23e2730](https://github.com/zgeoff/nixie/commit/23e273043d93e3a3c4823d1795e0555d24e9717f))
* **tasks:** read only the newest run for each listed task ([#2122](https://github.com/zgeoff/nixie/issues/2122)) ([035a84d](https://github.com/zgeoff/nixie/commit/035a84d3a48889a802c63c8ecb31f2b731ee8df1))
* **tasks:** reuse creation records when reading task briefs ([#2121](https://github.com/zgeoff/nixie/issues/2121)) ([2091ff4](https://github.com/zgeoff/nixie/commit/2091ff4b9590c14acb90f578e336be82ca2f7fd7))

## [0.174.3](https://github.com/zgeoff/nixie/compare/v0.174.2...v0.174.3) (2026-12-15)


### Performance Improvements

* **backup:** reduce startup cost for each test command ([#2102](https://github.com/zgeoff/nixie/issues/2102)) ([244dfef](https://github.com/zgeoff/nixie/commit/244dfef2679e404b135a319190f5cb28c9b0ebbd))

## [0.174.2](https://github.com/zgeoff/nixie/compare/v0.174.1...v0.174.2) (2026-12-15)


### Bug Fixes

* **deps:** update playwright-core to v1.65.2 ([#1897](https://github.com/zgeoff/nixie/issues/1897)) ([897b864](https://github.com/zgeoff/nixie/commit/897b8646f79301ad49bea738d998c77b781a570b))
* **deps:** update weekly updates ([#1849](https://github.com/zgeoff/nixie/issues/1849)) ([22dd26b](https://github.com/zgeoff/nixie/commit/22dd26bc8ea8e2b955498d9b7e95a14300254c60))

## [0.174.1](https://github.com/zgeoff/nixie/compare/v0.174.0...v0.174.1) (2026-12-15)


### Performance Improvements

* **server:** avoid retaining bundle text in test workers ([#2075](https://github.com/zgeoff/nixie/issues/2075)) ([929be65](https://github.com/zgeoff/nixie/commit/929be65a3de1fe1da9e12bfdce7c0b6848bb4b5b))

## [0.174.0](https://github.com/zgeoff/nixie/compare/v0.173.2...v0.174.0) (2026-12-15)


### ⚠ BREAKING CHANGES

* remove the code that keeps older releases' meanings ([#2087](https://github.com/zgeoff/nixie/issues/2087))
* **policy:** split note permissions by tool and effect ([#2089](https://github.com/zgeoff/nixie/issues/2089))

### Features

* **policy:** split note permissions by tool and effect ([#2089](https://github.com/zgeoff/nixie/issues/2089)) ([f626b6b](https://github.com/zgeoff/nixie/commit/f626b6b8fcb57a083c5b05f5eaddfa7af7b17920))


### Code Refactoring

* remove the code that keeps older releases' meanings ([#2087](https://github.com/zgeoff/nixie/issues/2087)) ([d468159](https://github.com/zgeoff/nixie/commit/d4681591554c79b8870cc5defe46d467f011d634))

## [0.173.2](https://github.com/zgeoff/nixie/compare/v0.173.1...v0.173.2) (2026-12-15)


### Bug Fixes

* **computer:** allow site tokens and report blocked browser requests ([#2086](https://github.com/zgeoff/nixie/issues/2086)) ([a0aa49b](https://github.com/zgeoff/nixie/commit/a0aa49b29aa93fdc5f84c97bda894ddd57a8374d))

## [0.173.1](https://github.com/zgeoff/nixie/compare/v0.173.0...v0.173.1) (2026-12-15)


### Bug Fixes

* **mail:** ask before retrying an unconfirmed send or reply ([#2069](https://github.com/zgeoff/nixie/issues/2069)) ([acb5170](https://github.com/zgeoff/nixie/commit/acb51709541dbc41b5faeec8d17e826a68469f88))

## [0.173.0](https://github.com/zgeoff/nixie/compare/v0.172.0...v0.173.0) (2026-12-14)


### Features

* **devices:** report live widget inputs and listeners ([#2059](https://github.com/zgeoff/nixie/issues/2059)) ([18b3d60](https://github.com/zgeoff/nixie/commit/18b3d60b2788a3d15f34c6c15e899c8fc72d64af))
* **skills:** let modules supply read-only skills for selected runs ([#2055](https://github.com/zgeoff/nixie/issues/2055)) ([13e7954](https://github.com/zgeoff/nixie/commit/13e795445fa945bdf2f5669556307d6072a77863))


### Bug Fixes

* **actions:** show the full history of an uncertain action ([#2062](https://github.com/zgeoff/nixie/issues/2062)) ([ff98442](https://github.com/zgeoff/nixie/commit/ff98442c6ef06da272dbd48c572ab9019348da24))
* **devices:** explain why a device preview has no picture ([#2053](https://github.com/zgeoff/nixie/issues/2053)) ([fb4f080](https://github.com/zgeoff/nixie/commit/fb4f08025584b4582003bd85562aad441d8584a5))
* **mail:** remember the sender when reading sent messages ([#2064](https://github.com/zgeoff/nixie/issues/2064)) ([cb54b2d](https://github.com/zgeoff/nixie/commit/cb54b2d4ff679787dbd446d02ae0411376876a14))
* **render:** flush large preview replies through one writer ([#2052](https://github.com/zgeoff/nixie/issues/2052)) ([3ad8759](https://github.com/zgeoff/nixie/commit/3ad8759c49fb4eaf6c2960157b840becd404402c))
* **sessions:** keep the prompt and tools together across compaction ([#2066](https://github.com/zgeoff/nixie/issues/2066)) ([031b45f](https://github.com/zgeoff/nixie/commit/031b45f5321b5dee655c4e07e33abfbb3d8fc6ae))


### Performance Improvements

* **notebook:** reuse fixed tool schemas across registries ([#2050](https://github.com/zgeoff/nixie/issues/2050)) ([faaca0b](https://github.com/zgeoff/nixie/commit/faaca0b8b6e8292e37048f6226eb1027546c203b))
* reuse compiler build info for repeat type checks ([#2054](https://github.com/zgeoff/nixie/issues/2054)) ([4c0d792](https://github.com/zgeoff/nixie/commit/4c0d79214b43176cd2073a8a295a232a38c86d6b))
* **sessions:** render the system prompt once per loop step ([#2065](https://github.com/zgeoff/nixie/issues/2065)) ([ecd41ec](https://github.com/zgeoff/nixie/commit/ecd41ec7e6ed9b591a38c6a027f5de91c47ed785))

## [0.172.0](https://github.com/zgeoff/nixie/compare/v0.171.0...v0.172.0) (2026-12-14)


### ⚠ BREAKING CHANGES

* **reminders:** turn reminders off with an explicit null ([#2060](https://github.com/zgeoff/nixie/issues/2060))

### Features

* **reminders:** turn reminders off with an explicit null ([#2060](https://github.com/zgeoff/nixie/issues/2060)) ([d2619cc](https://github.com/zgeoff/nixie/commit/d2619cc8bb2240b0b1d6e45f66cc0803a578b0a8))

## [0.171.0](https://github.com/zgeoff/nixie/compare/v0.170.1...v0.171.0) (2026-12-14)


### ⚠ BREAKING CHANGES

* **client:** lock a browser session and reopen it with a passkey ([#2039](https://github.com/zgeoff/nixie/issues/2039))
* **devices:** publish reusable widgets and place instances in layouts ([#2040](https://github.com/zgeoff/nixie/issues/2040))
* **projects:** keep private files and revisions on the host ([#2031](https://github.com/zgeoff/nixie/issues/2031))
* **deploy:** Update the server, web and backup images together. Remove harness and auth_header from the reference chat profile and set api and context_window.

### Features

* **client:** lock a browser session and reopen it with a passkey ([#2039](https://github.com/zgeoff/nixie/issues/2039)) ([68a66c7](https://github.com/zgeoff/nixie/commit/68a66c7290151c3719c9cb7009123cfa46237768))
* **conversation:** let the user share when others are around ([#2032](https://github.com/zgeoff/nixie/issues/2032)) ([d9d92b8](https://github.com/zgeoff/nixie/commit/d9d92b83b75fe15ab4dfa48fc855ebef8f16302f))
* **deploy:** use the loop in compose and kubernetes ([#2030](https://github.com/zgeoff/nixie/issues/2030)) ([c2534ba](https://github.com/zgeoff/nixie/commit/c2534bac29fcab530b7e1f6f4bc25d426100c8b6))
* **devices:** publish reusable widgets and place instances in layouts ([#2040](https://github.com/zgeoff/nixie/issues/2040)) ([3d07a8f](https://github.com/zgeoff/nixie/commit/3d07a8f13d3680e9249ba91732a1ccb6f6b2963a))
* **projects:** keep private files and revisions on the host ([#2031](https://github.com/zgeoff/nixie/issues/2031)) ([226ebaf](https://github.com/zgeoff/nixie/commit/226ebaf0a28b99ebc062b7af7c3ee95210cfa218))


### Bug Fixes

* **ci:** resume tagged releases and stabilize guest cleanup tests ([#2045](https://github.com/zgeoff/nixie/issues/2045)) ([9b43998](https://github.com/zgeoff/nixie/commit/9b439986d19397de3e95652c9fd58f6f6dde81f9))
* **memory:** index tool results by parent to speed up recall ([#2042](https://github.com/zgeoff/nixie/issues/2042)) ([fcb4d90](https://github.com/zgeoff/nixie/commit/fcb4d907a52e0c1398c61b2d0e6b7771f644003e))

## [0.170.1](https://github.com/zgeoff/nixie/compare/v0.170.0...v0.170.1) (2026-12-14)


### Bug Fixes

* **test-utils:** read the tools sent to the active loop step ([#2041](https://github.com/zgeoff/nixie/issues/2041)) ([3518fca](https://github.com/zgeoff/nixie/commit/3518fcaeaad8aea156adecf6aae38bfec03c6883))

## [0.170.0](https://github.com/zgeoff/nixie/compare/v0.169.0...v0.170.0) (2026-12-14)


### ⚠ BREAKING CHANGES

* **prompts:** edit versioned prompt text without choosing file paths ([#2033](https://github.com/zgeoff/nixie/issues/2033))
* **models:** Remove harness from every profile, set api and context_window in place of context_tokens, and remove the conversation image from the sandbox manifest. Clients should stop reading isKept on replies.
* **calls:** Remove models.roles.call and the old voice configuration. To enable calls, select grok-voice, use a dedicated credential and specify the model, voice and price in voice/voice.yaml. Clients must use the audio relay.
* **images:** tool results no longer include isShown or roomLeft. Use the image limits on each model profile to bound individual requests.

### Features

* **calls:** let grok voice answer directly through the call relay ([#2014](https://github.com/zgeoff/nixie/issues/2014)) ([e732209](https://github.com/zgeoff/nixie/commit/e732209ca5c0fdd6924653e6a1f4534228f47441))
* **calls:** retire the hand-off runner and use native speech ([#2028](https://github.com/zgeoff/nixie/issues/2028)) ([aa7fa53](https://github.com/zgeoff/nixie/commit/aa7fa53302e747e489c243f7f2a198b5d58efb1e))
* **prompts:** edit versioned prompt text without choosing file paths ([#2033](https://github.com/zgeoff/nixie/issues/2033)) ([77bc4d1](https://github.com/zgeoff/nixie/commit/77bc4d1c7bd45cd75a61726fd1aa2ef6a420894b))


### Bug Fixes

* **sessions:** resume interrupted tool calls after a forget ([#2037](https://github.com/zgeoff/nixie/issues/2037)) ([ef6c306](https://github.com/zgeoff/nixie/commit/ef6c30678247630202c5446a19ac4c6d7a3ebfd4))


### Code Refactoring

* **images:** remove session image caps ([#2027](https://github.com/zgeoff/nixie/issues/2027)) ([352800b](https://github.com/zgeoff/nixie/commit/352800bfc99d6f8ee8bb3de74cf87224f0462605))
* **models:** run every model profile on the loop ([#2029](https://github.com/zgeoff/nixie/issues/2029)) ([0a3021c](https://github.com/zgeoff/nixie/commit/0a3021ce8cfab01fae0118bb1d0aceefdb549f45))

## [0.169.0](https://github.com/zgeoff/nixie/compare/v0.168.1...v0.169.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* **notebook:** add checklists, memory links and scheduled retirement ([#2020](https://github.com/zgeoff/nixie/issues/2020))

### Features

* **coding:** read saved notes without waking the conversation ([#2016](https://github.com/zgeoff/nixie/issues/2016)) ([d5248f3](https://github.com/zgeoff/nixie/commit/d5248f325a21817ac30136f82484d853d2aa8558))
* **devices:** identify message sources and announce computer viewing ([#2022](https://github.com/zgeoff/nixie/issues/2022)) ([61a6aa5](https://github.com/zgeoff/nixie/commit/61a6aa56460a5a261a5d889a099e029a91f30ca0))
* **images:** forget drawings under the permanent deletion rules ([#2025](https://github.com/zgeoff/nixie/issues/2025)) ([00f2c00](https://github.com/zgeoff/nixie/commit/00f2c003646bc8ce1b67f3a6144cd130354e0825))
* **notebook:** add checklists, memory links and scheduled retirement ([#2020](https://github.com/zgeoff/nixie/issues/2020)) ([3557fdf](https://github.com/zgeoff/nixie/commit/3557fdfd47fdfdeb4e43451d54f69e58d064c742))
* **prompts:** propose persona edits and add conversation guidance ([#2019](https://github.com/zgeoff/nixie/issues/2019)) ([b0df68f](https://github.com/zgeoff/nixie/commit/b0df68feef0e84097feedcdd83f1419abe271ca3))
* **tasks:** let scheduled runs continue their conversation ([#2017](https://github.com/zgeoff/nixie/issues/2017)) ([af60bca](https://github.com/zgeoff/nixie/commit/af60bca7794798a7c1c3d9d6012b5c49f13de05c))


### Bug Fixes

* **connections:** distinguish a refresh outage from a reconnect ([#2018](https://github.com/zgeoff/nixie/issues/2018)) ([80f976e](https://github.com/zgeoff/nixie/commit/80f976e073023b7b1436c4e19d12252023b6e090))
* **sessions:** show when waiting work was held and for how long ([#2023](https://github.com/zgeoff/nixie/issues/2023)) ([eb75d55](https://github.com/zgeoff/nixie/commit/eb75d55bebe60a5bac91593db68c55c9f91274ee))
* **tools:** preserve rule notices and distinguish mandate ids ([#2015](https://github.com/zgeoff/nixie/issues/2015)) ([6a854bb](https://github.com/zgeoff/nixie/commit/6a854bb02d4961813c98aa795161c621f9190163))

## [0.168.1](https://github.com/zgeoff/nixie/compare/v0.168.0...v0.168.1) (2026-12-13)


### Bug Fixes

* **web:** skip presence on device view and refresh new images ([#2013](https://github.com/zgeoff/nixie/issues/2013)) ([8d3d8ca](https://github.com/zgeoff/nixie/commit/8d3d8caa0a4c93f01b086f2ebb1b51933fd11fc7))

## [0.168.0](https://github.com/zgeoff/nixie/compare/v0.167.0...v0.168.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* **devices:** draw previews with the live screen components ([#2009](https://github.com/zgeoff/nixie/issues/2009))

### Features

* **research:** try voice calls with local interruption detection ([#1992](https://github.com/zgeoff/nixie/issues/1992)) ([6d2add2](https://github.com/zgeoff/nixie/commit/6d2add27d5286501e2d203464632e7834738fbcf))


### Bug Fixes

* **reminders:** explain when to set a reminder for yourself ([#2011](https://github.com/zgeoff/nixie/issues/2011)) ([d0465a8](https://github.com/zgeoff/nixie/commit/d0465a84b99d609b79cccef2d1f1958a1dde9031))
* **skills:** explain covered tools when writing a skill ([#2010](https://github.com/zgeoff/nixie/issues/2010)) ([8b2bc8f](https://github.com/zgeoff/nixie/commit/8b2bc8f1771ee54450da8db82e2fb0414ca22546))


### Code Refactoring

* **devices:** draw previews with the live screen components ([#2009](https://github.com/zgeoff/nixie/issues/2009)) ([623a12b](https://github.com/zgeoff/nixie/commit/623a12be77db1a5b422e1b2e6f01faf250b02748))

## [0.167.0](https://github.com/zgeoff/nixie/compare/v0.166.0...v0.167.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* **devices:** read region content and save previews on request ([#1994](https://github.com/zgeoff/nixie/issues/1994))

### Features

* **connections:** list accounts available to the assistant ([#1995](https://github.com/zgeoff/nixie/issues/1995)) ([e67427d](https://github.com/zgeoff/nixie/commit/e67427d975b92c590f4e65a5506bf67156981f61))
* **conversation:** wake the loop after a quiet interval ([#1997](https://github.com/zgeoff/nixie/issues/1997)) ([99ba404](https://github.com/zgeoff/nixie/commit/99ba404fc50e84248fc91a1b2cbe4d1624b382ea))
* **devices:** read region content and save previews on request ([#1994](https://github.com/zgeoff/nixie/issues/1994)) ([ad5305f](https://github.com/zgeoff/nixie/commit/ad5305f930f06e3e4764cc4a30181cd10046dd25))
* **devices:** remove old devices from the web app ([#2004](https://github.com/zgeoff/nixie/issues/2004)) ([26d819f](https://github.com/zgeoff/nixie/commit/26d819fd304769079db1c638f8407155ce5845bf))
* **drive:** move private files to trash under delete rules ([#2006](https://github.com/zgeoff/nixie/issues/2006)) ([f935fc3](https://github.com/zgeoff/nixie/commit/f935fc30867abcff5d6be1596b2e0920abfda274))
* **mail:** distinguish owner and assistant addresses in rules ([#2001](https://github.com/zgeoff/nixie/issues/2001)) ([7967d36](https://github.com/zgeoff/nixie/commit/7967d366a6c41a39c36d4a9c173e378104c67b44))


### Bug Fixes

* **coding:** show pending starts and notify the caller of the outcome ([#2000](https://github.com/zgeoff/nixie/issues/2000)) ([4399666](https://github.com/zgeoff/nixie/commit/43996669daae20e334b932dd9e44438a9e1ea999))
* **devices:** load html regions in the signed-in device view ([#2003](https://github.com/zgeoff/nixie/issues/2003)) ([1a0d3f9](https://github.com/zgeoff/nixie/commit/1a0d3f9c64ee0132a0264ec480f24ebf58f865f9))
* **devices:** report unsupported content without blanking other regions ([#2007](https://github.com/zgeoff/nixie/issues/2007)) ([b489d46](https://github.com/zgeoff/nixie/commit/b489d460545622a791120e51f4e06cd1942489f9))
* **images:** finish the turn when a drawing preview cannot fit ([#1999](https://github.com/zgeoff/nixie/issues/1999)) ([8d32298](https://github.com/zgeoff/nixie/commit/8d322987aa739681b8ca81ceedb5983a430e940a))
* **sessions:** describe rebuilds and image previews accurately ([#2005](https://github.com/zgeoff/nixie/issues/2005)) ([c061bf4](https://github.com/zgeoff/nixie/commit/c061bf4ef6b2df58a435b3931823d2f262471e51))

## [0.166.0](https://github.com/zgeoff/nixie/compare/v0.165.0...v0.166.0) (2026-12-13)


### Features

* **chat:** send photos and audio without a caption ([#1988](https://github.com/zgeoff/nixie/issues/1988)) ([adfaead](https://github.com/zgeoff/nixie/commit/adfaeada771fd7fcf26e4525f23d09253935f64b))
* **skills:** edit and retire skills without manual reloads ([#1991](https://github.com/zgeoff/nixie/issues/1991)) ([66e3386](https://github.com/zgeoff/nixie/commit/66e338655b1c123c8dcf3a2115ca38957be906e0))


### Bug Fixes

* **memory:** show the original and edit dates on changed memories ([#1990](https://github.com/zgeoff/nixie/issues/1990)) ([ef23b03](https://github.com/zgeoff/nixie/commit/ef23b030540f2c923eed536ee72204b0436ee393))
* **notebook:** report only broken links to the assistant ([#1993](https://github.com/zgeoff/nixie/issues/1993)) ([4b1f5f2](https://github.com/zgeoff/nixie/commit/4b1f5f228f184e5c3ef74f3de340e27c222789f1))
* **tasks:** reject unknown scheduled tools before approval ([#1989](https://github.com/zgeoff/nixie/issues/1989)) ([8a973c4](https://github.com/zgeoff/nixie/commit/8a973c4106365fb2285aa71bec13fb292f872fed))

## [0.165.0](https://github.com/zgeoff/nixie/compare/v0.164.0...v0.165.0) (2026-12-13)


### Features

* **skills:** show a skill before the loop calls a tool it covers ([#1984](https://github.com/zgeoff/nixie/issues/1984)) ([059a78f](https://github.com/zgeoff/nixie/commit/059a78f2ac0159fe7ea07bee01357076ab03c807))

## [0.164.0](https://github.com/zgeoff/nixie/compare/v0.163.2...v0.164.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* **models:** Replace harness: codex with harness: loop, set api: openai-responses and context_window, and replace chatgpt_login with plan_login. Remove codex from custom sandbox manifests and include loop.

### Bug Fixes

* **coding:** keep the reply when the latest turn exceeds the tail limit ([#1982](https://github.com/zgeoff/nixie/issues/1982)) ([fc16f67](https://github.com/zgeoff/nixie/commit/fc16f67ed1f4b4b16ea3f4377537370582eab4e0))
* **sessions:** let fresh tasks fetch pages after a session reset ([#1981](https://github.com/zgeoff/nixie/issues/1981)) ([08e0798](https://github.com/zgeoff/nixie/commit/08e0798c55004f8d04731a7a9d78f18626f8056e))
* **sessions:** let the loop end a wake silently without skipping a reply ([#1980](https://github.com/zgeoff/nixie/issues/1980)) ([fcc43cd](https://github.com/zgeoff/nixie/commit/fcc43cd5fd4128f4156c2fcb40f6140516b466bc))
* **sessions:** omit memory index counts from the model input ([#1979](https://github.com/zgeoff/nixie/issues/1979)) ([a6c5f4e](https://github.com/zgeoff/nixie/commit/a6c5f4e8dd30e2a44140d7c6b41afc7fab369c53))
* **sessions:** stop claiming the owner approved retrieved self-notes ([#1977](https://github.com/zgeoff/nixie/issues/1977)) ([4477141](https://github.com/zgeoff/nixie/commit/4477141383eec9d4e33ae79418c507c62e89353e))


### Code Refactoring

* **models:** remove the codex harness and its sandbox image ([#1978](https://github.com/zgeoff/nixie/issues/1978)) ([528a194](https://github.com/zgeoff/nixie/commit/528a194c7220240d6ae5fcbcd913b0d9e77fbb99))

## [0.163.2](https://github.com/zgeoff/nixie/compare/v0.163.1...v0.163.2) (2026-12-12)


### Bug Fixes

* **computer:** stop public secret rules refusing a site's own cookies ([#1974](https://github.com/zgeoff/nixie/issues/1974)) ([c8968ad](https://github.com/zgeoff/nixie/commit/c8968add6144b772958d5373de04959a86b37384))
* **tools:** match a search word only at the start of a longer word ([#1973](https://github.com/zgeoff/nixie/issues/1973)) ([1c4336c](https://github.com/zgeoff/nixie/commit/1c4336c0213b0fafa30847f1367c6f45ca893040))

## [0.163.1](https://github.com/zgeoff/nixie/compare/v0.163.0...v0.163.1) (2026-12-12)


### Bug Fixes

* **server:** accept a loop profile in the published config schema ([aa9bc6c](https://github.com/zgeoff/nixie/commit/aa9bc6cbddf3a7f4266858224b75d154a1a39c9f))
* **sessions:** mark a loop task as run so a restart leaves it waiting ([aa9bc6c](https://github.com/zgeoff/nixie/commit/aa9bc6cbddf3a7f4266858224b75d154a1a39c9f))

## [0.163.0](https://github.com/zgeoff/nixie/compare/v0.162.0...v0.163.0) (2026-12-12)


### ⚠ BREAKING CHANGES

* **memory:** apply memory writes under the rules, citing events ([#1958](https://github.com/zgeoff/nixie/issues/1958))

### Features

* **memory:** apply memory writes under the rules, citing events ([#1958](https://github.com/zgeoff/nixie/issues/1958)) ([19c5f5c](https://github.com/zgeoff/nixie/commit/19c5f5c00f716713f06364d1cd09479706f38e13))

## [0.162.0](https://github.com/zgeoff/nixie/compare/v0.161.0...v0.162.0) (2026-12-12)


### Features

* **models:** serve roles on the loop harness in a release build ([#1966](https://github.com/zgeoff/nixie/issues/1966)) ([6075e91](https://github.com/zgeoff/nixie/commit/6075e913b84825ff1a7fca7304fa9b410128edff))
* **sessions:** add tool search to the loop harness ([#1965](https://github.com/zgeoff/nixie/issues/1965)) ([16677fd](https://github.com/zgeoff/nixie/commit/16677fd82bae6d4e919168aef671150a2bad8683))

## [0.161.0](https://github.com/zgeoff/nixie/compare/v0.160.0...v0.161.0) (2026-12-12)


### Features

* **loop:** write each model api's tool search shapes in its payload ([#1963](https://github.com/zgeoff/nixie/issues/1963)) ([92ac85f](https://github.com/zgeoff/nixie/commit/92ac85fa8088b59dd3d6b2c70f12c3a52ab4a5da))

## [0.160.0](https://github.com/zgeoff/nixie/compare/v0.159.0...v0.160.0) (2026-12-12)


### Features

* **wire:** mark a loop tool as deferred and a result's loaded tools ([#1961](https://github.com/zgeoff/nixie/issues/1961)) ([82dab82](https://github.com/zgeoff/nixie/commit/82dab820c4917746278b43165042f3cde64ae847))

## [0.159.0](https://github.com/zgeoff/nixie/compare/v0.158.0...v0.159.0) (2026-12-11)


### Features

* **sessions:** run the checker role on the loop harness ([#1957](https://github.com/zgeoff/nixie/issues/1957)) ([a022f60](https://github.com/zgeoff/nixie/commit/a022f60f4ad8a01b89c5081f7c2c54043b290eff))

## [0.158.0](https://github.com/zgeoff/nixie/compare/v0.157.0...v0.158.0) (2026-12-11)


### ⚠ BREAKING CHANGES

* **contract:** nixie refuses to start its sandboxes against an impd older than 9.
* **tasks:** let any log read name its thread, and drop the log grant ([#1946](https://github.com/zgeoff/nixie/issues/1946))
* **passkeys:** vault.add, vault.groups.add, vault.groups.remove, vault.groups.setDefault and connections.turnOff take no passkey input, and the vault write and admin bindings for those changes are gone. connections.finishConsent takes an optional passkey.
* **policy:** a rule with no destinations that covered a send or a write reads as @known, @self and @task until the repo names its destinations, so write them into each such rule. A reply to a sender that no rule covers asks. The place records no longer carry a level, and the contract drops placeActed and the raises_destination refusal.

### Features

* **contract:** carry kept replies and an invalidation's scope ([#1951](https://github.com/zgeoff/nixie/issues/1951)) ([7c371fd](https://github.com/zgeoff/nixie/commit/7c371fd5ea8f88c0f0fe400d6742dd1b391308b7))
* **contract:** move nixie to orpc 2.0 ([#1879](https://github.com/zgeoff/nixie/issues/1879)) ([183a610](https://github.com/zgeoff/nixie/commit/183a610e50b77f82d83fb0c456fa626ae4d33a11))
* **passkeys:** tap only for what a stolen session could use ([#1941](https://github.com/zgeoff/nixie/issues/1941)) ([2a588c8](https://github.com/zgeoff/nixie/commit/2a588c807b92f5a463670c9fc3bd912ff285a25c))
* **policy:** let rules decide every destination ([#1927](https://github.com/zgeoff/nixie/issues/1927)) ([9e92182](https://github.com/zgeoff/nixie/commit/9e9218239056e8da4b8b8e229146a14c0f8b6a1d))
* **sessions:** keep images in the loop step's transcript ([#1943](https://github.com/zgeoff/nixie/issues/1943)) ([7622e3e](https://github.com/zgeoff/nixie/commit/7622e3eba83b6cf4fb6ba0085fd7b14b26891258))
* **tasks:** let any log read name its thread, and drop the log grant ([#1946](https://github.com/zgeoff/nixie/issues/1946)) ([e228142](https://github.com/zgeoff/nixie/commit/e228142057aa44b462478334ad8b4f0d92a12451))
* **web:** show kept replies and hide transcript records by default ([#1954](https://github.com/zgeoff/nixie/issues/1954)) ([5091fec](https://github.com/zgeoff/nixie/commit/5091fec649781a467a565ac310b944eb1d53f44e))


### Bug Fixes

* **definitions:** keep the last group check out of its projection ([#1944](https://github.com/zgeoff/nixie/issues/1944)) ([27105f6](https://github.com/zgeoff/nixie/commit/27105f6d83287b8f190f018accd34dffc6026359))
* **sandbox:** require the loop image and fix the manifest print test ([#1940](https://github.com/zgeoff/nixie/issues/1940)) ([216552a](https://github.com/zgeoff/nixie/commit/216552ad498b337d8fabda76876dffd9f8cabf75))
* **sessions:** start the loop guest with no env file ([#1947](https://github.com/zgeoff/nixie/issues/1947)) ([6c63b98](https://github.com/zgeoff/nixie/commit/6c63b9826420664b2e49eba83e47da81a09c15c8))
* **web:** read every topic again when a live stream replaces another ([#1945](https://github.com/zgeoff/nixie/issues/1945)) ([d4a0cdb](https://github.com/zgeoff/nixie/commit/d4a0cdb6f05cfed3c584544a3c6c470399f0c2bf))

## [0.157.0](https://github.com/zgeoff/nixie/compare/v0.156.0...v0.157.0) (2026-12-11)


### Features

* **loop:** add the loop profile and start the real guest ([#1935](https://github.com/zgeoff/nixie/issues/1935)) ([467c555](https://github.com/zgeoff/nixie/commit/467c555ccd35136026eb703af599d8c018f9f546))


### Bug Fixes

* **mail:** let the fastmail token reach its regional hosts ([#1936](https://github.com/zgeoff/nixie/issues/1936)) ([0f04916](https://github.com/zgeoff/nixie/commit/0f04916eb2d694bedc40eababf2620144621e06e))

## [0.156.0](https://github.com/zgeoff/nixie/compare/v0.155.0...v0.156.0) (2026-12-11)


### Features

* **sessions:** compact the loop step's transcript and handle overflow ([#1932](https://github.com/zgeoff/nixie/issues/1932)) ([a083937](https://github.com/zgeoff/nixie/commit/a0839376a1a346ece003b569d6e4d4773a4db2dc))

## [0.155.0](https://github.com/zgeoff/nixie/compare/v0.154.0...v0.155.0) (2026-12-11)


### Features

* **loop:** add the loop harness's guest and its 4 model adapters ([#1931](https://github.com/zgeoff/nixie/issues/1931)) ([bbdd26c](https://github.com/zgeoff/nixie/commit/bbdd26ce6ef788d2ca163f065a393c4e629b3c30))

## [0.154.0](https://github.com/zgeoff/nixie/compare/v0.153.0...v0.154.0) (2026-12-11)


### Features

* **log:** invalidate every live transcript when a forget finishes ([#1929](https://github.com/zgeoff/nixie/issues/1929)) ([7fc21b6](https://github.com/zgeoff/nixie/commit/7fc21b6a75bb98e128f3736ae1b44a69d75ef264))

## [0.153.0](https://github.com/zgeoff/nixie/compare/v0.152.0...v0.153.0) (2026-12-10)


### Features

* **sessions:** add the loop harness's task step and its recovery ([#1923](https://github.com/zgeoff/nixie/issues/1923)) ([b617c2f](https://github.com/zgeoff/nixie/commit/b617c2f32cc1dce65232d200cbdabb046fe0fbd7))

## [0.152.0](https://github.com/zgeoff/nixie/compare/v0.151.0...v0.152.0) (2026-12-09)


### ⚠ BREAKING CHANGES

* **log:** the published API contract drops the worker field of a record, the worker.text and worker.detail clipped fields, the worker payload of a record read, and the forgettable kinds worker.run_ended and worker.turn_ended.

### Features

* **log:** purge the worker records ([#1918](https://github.com/zgeoff/nixie/issues/1918)) ([ed21534](https://github.com/zgeoff/nixie/commit/ed21534360c559de7f484c69108eb8d6eee668f4))

## [0.151.0](https://github.com/zgeoff/nixie/compare/v0.150.0...v0.151.0) (2026-12-09)


### Features

* **sessions:** add the loop step's pickers, guest port and turn lookup ([#1915](https://github.com/zgeoff/nixie/issues/1915)) ([c6c7513](https://github.com/zgeoff/nixie/commit/c6c751318ed626e218e1b652a9076a77bf9f4cb7))
* **verify:** describe each feature as a map ([#1870](https://github.com/zgeoff/nixie/issues/1870)) ([484d6e0](https://github.com/zgeoff/nixie/commit/484d6e009fa47ba7c818d9f172f41c76534406bf))

## [0.150.0](https://github.com/zgeoff/nixie/compare/v0.149.0...v0.150.0) (2026-12-09)


### ⚠ BREAKING CHANGES

* **secrets:** scrub each secret once, with one minimum length ([#1906](https://github.com/zgeoff/nixie/issues/1906))
* **tasks:** a config that sets models.roles.worker, models.limits.workerRun or tasks.workerRuns now fails to load and says to remove the key.
* **policy:** rules files must use tasks, the context task and the condition variable task. The seed refuses the retired names.

### Features

* **definitions:** propose the rule changes a new job needs ([#1910](https://github.com/zgeoff/nixie/issues/1910)) ([1f02917](https://github.com/zgeoff/nixie/commit/1f029171bf12b63ad2d6b17aed65655e965878a6))
* **models:** add the loop harness's transcript records ([#1905](https://github.com/zgeoff/nixie/issues/1905)) ([6665146](https://github.com/zgeoff/nixie/commit/66651463d216c50087f7f44e19c2818c91091f38))
* **policy:** name tasks in rules, and let a rule list exceptions ([#1907](https://github.com/zgeoff/nixie/issues/1907)) ([27b12f0](https://github.com/zgeoff/nixie/commit/27b12f05547e10f9b57f11c0c7acdd7021fe1f07))
* **tasks:** let a started task load the skills its start names ([#1903](https://github.com/zgeoff/nixie/issues/1903)) ([51959a5](https://github.com/zgeoff/nixie/commit/51959a57df4a9cdfa44dcc24129f14ae915fd6eb))
* **tasks:** remove workers ([#1909](https://github.com/zgeoff/nixie/issues/1909)) ([4089cb0](https://github.com/zgeoff/nixie/commit/4089cb0e878ffdd5c94aea9f79c92b961a414720))
* **tools:** record a loop step's tool calls and drop transcript keys ([#1912](https://github.com/zgeoff/nixie/issues/1912)) ([b762b83](https://github.com/zgeoff/nixie/commit/b762b83d95abdf15fda9ca6ea04e53959e2de1b1))


### Bug Fixes

* **images:** say the user sees a picture only through file.send ([#1899](https://github.com/zgeoff/nixie/issues/1899)) ([edef076](https://github.com/zgeoff/nixie/commit/edef07699183c2af456684cd7da35be8b812add0))
* **secrets:** scrub each secret once, with one minimum length ([#1906](https://github.com/zgeoff/nixie/issues/1906)) ([7357b3b](https://github.com/zgeoff/nixie/commit/7357b3b943ef07bed68860c021753d1ccb456c94))

## [0.149.0](https://github.com/zgeoff/nixie/compare/v0.148.0...v0.149.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* **wallet:** vault.add of a card and vault.update no longer take currency, frameOrigins or monthlyBudget, and the BAD_BUDGET error is gone. A request that still sends one is refused. A migration drops the card limits and the wallet budgets.

### Features

* **wallet:** spend inside the limits the user sets ([#1883](https://github.com/zgeoff/nixie/issues/1883)) ([28baa8b](https://github.com/zgeoff/nixie/commit/28baa8bf72fbba18bd5879a3f6f768a9d6bfb6c5))

## [0.148.0](https://github.com/zgeoff/nixie/compare/v0.147.0...v0.148.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* **approvals:** a chain step in the approvals contract has a required label, and its kind is a plain string with no fixed list.

### Features

* **approvals:** send a label with each approval chain step ([#1880](https://github.com/zgeoff/nixie/issues/1880)) ([29acf2b](https://github.com/zgeoff/nixie/commit/29acf2bfc5697f46155a54a137ddad555ddd35cb))

## [0.147.0](https://github.com/zgeoff/nixie/compare/v0.146.0...v0.147.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* **calls:** ring the user with the call.ring tool ([#1873](https://github.com/zgeoff/nixie/issues/1873))
* **calls:** answer or decline a ring, and set do not disturb ([#1868](https://github.com/zgeoff/nixie/issues/1868))

### Features

* **calls:** answer or decline a ring, and set do not disturb ([#1868](https://github.com/zgeoff/nixie/issues/1868)) ([c1c363a](https://github.com/zgeoff/nixie/commit/c1c363a46f3adc3bc167b661b6840098cc057b29))
* **calls:** ring the user with the call.ring tool ([#1873](https://github.com/zgeoff/nixie/issues/1873)) ([842d3a1](https://github.com/zgeoff/nixie/commit/842d3a133b8043bd272ca686249a3d06f8d18384))
* **calls:** show captions on the call screen and time each turn ([#1875](https://github.com/zgeoff/nixie/issues/1875)) ([dc77833](https://github.com/zgeoff/nixie/commit/dc77833e64fd3f31a209388ed644fdc3a4bfe7ef))


### Bug Fixes

* **tools:** cut cost, review and caution wording from tool text ([#1863](https://github.com/zgeoff/nixie/issues/1863)) ([3764f36](https://github.com/zgeoff/nixie/commit/3764f364f13a281ab1f89c9f7c2d1086c66554b8))

## [0.146.0](https://github.com/zgeoff/nixie/compare/v0.145.0...v0.146.0) (2026-12-07)


### ⚠ BREAKING CHANGES

* **passkeys:** give a new passkey its lock copy while it is added ([#1866](https://github.com/zgeoff/nixie/issues/1866))
* **vault:** vault.lock no longer takes a passkey or a PRF output, and vault.addLockPasskey, the add_passkey and lock ops of locked_answer and the ALREADY_COPY error are gone.
* **vault:** the opening calls answer KEY_MISMATCH, and the API hook readEntrySalt of the vault lock reader is now readEntryChallenge.
* **vault:** passkeys.list returns hasLockCopy for each passkey, and the API hook readVaultPRFSalt is now readVaultLock.

### Features

* **passkeys:** give a new passkey its lock copy while it is added ([#1866](https://github.com/zgeoff/nixie/issues/1866)) ([3226aec](https://github.com/zgeoff/nixie/commit/3226aec875ad0756343549dd01f17f7aaf87fe47))
* **vault:** lock an entry with a button and no passkey tap ([#1865](https://github.com/zgeoff/nixie/issues/1865)) ([63ff028](https://github.com/zgeoff/nixie/commit/63ff028982c43959b7a026c27ee4e3e0ad8cecdc))
* **vault:** open a sealed entry with any passkey that holds a copy ([#1859](https://github.com/zgeoff/nixie/issues/1859)) ([345f113](https://github.com/zgeoff/nixie/commit/345f1131588bda84b6137a3a3a6f67f135cc19f8))
* **vault:** store a lock key pair, its copies and a recovery copy ([#1855](https://github.com/zgeoff/nixie/issues/1855)) ([4666f5b](https://github.com/zgeoff/nixie/commit/4666f5b2e2b6e65419bb46d470e5427b36de1608))


### Bug Fixes

* **deps:** update @tanstack/react-start to v1.170.0 ([#1844](https://github.com/zgeoff/nixie/issues/1844)) ([1fa75ea](https://github.com/zgeoff/nixie/commit/1fa75ea17a84fcf06e8f92760e28021bd7668c15))

## [0.145.0](https://github.com/zgeoff/nixie/compare/v0.144.0...v0.145.0) (2026-12-05)


### ⚠ BREAKING CHANGES

* **wallet:** pay with a card from the vault ([#1811](https://github.com/zgeoff/nixie/issues/1811))
* **wallet:** keep cards and their budgets in the vault ([#1799](https://github.com/zgeoff/nixie/issues/1799))

### Features

* **policy:** let a loop body read only its element ([#1815](https://github.com/zgeoff/nixie/issues/1815)) ([5fc2556](https://github.com/zgeoff/nixie/commit/5fc25567be8fac94ee64a0618164bb3b439c34ed))
* **testing:** print test prep steps and share path-free templates ([#1832](https://github.com/zgeoff/nixie/issues/1832)) ([397fb28](https://github.com/zgeoff/nixie/commit/397fb288bc095e9360cda3a206c9865684323832))
* **wallet:** keep cards and their budgets in the vault ([#1799](https://github.com/zgeoff/nixie/issues/1799)) ([594cd55](https://github.com/zgeoff/nixie/commit/594cd55bc2aa530b74a1607b2ec41722b138661d))
* **wallet:** pay with a card from the vault ([#1811](https://github.com/zgeoff/nixie/issues/1811)) ([55f7bf5](https://github.com/zgeoff/nixie/commit/55f7bf54000084fa002b627879eacfaa97cacbb3))


### Bug Fixes

* **computer:** end a hold when its end record commits ([#1831](https://github.com/zgeoff/nixie/issues/1831)) ([b253ada](https://github.com/zgeoff/nixie/commit/b253adac60cbd77f900881b56a4371ec903ea6e2))
* **credentials:** scan for the push key in every scan ([#1821](https://github.com/zgeoff/nixie/issues/1821)) ([c416951](https://github.com/zgeoff/nixie/commit/c4169511734b955755f15532c0f2ea6316b8d9e2))
* **deps:** update @zgeoff/std to v0.8.2 ([#1797](https://github.com/zgeoff/nixie/issues/1797)) ([9c4af26](https://github.com/zgeoff/nixie/commit/9c4af264c029da149074db002c4d14269e088162))
* **log:** mark a record's live topics once its row is inserted ([ab3b234](https://github.com/zgeoff/nixie/commit/ab3b234b08cce67adac81e6f85511cc87d91aeaf))
* **review:** drop the duplicate project-testing rule ([#1818](https://github.com/zgeoff/nixie/issues/1818)) ([45a860b](https://github.com/zgeoff/nixie/commit/45a860b651d1b67474ed06482487c84845350ad9))
* **test:** stop a shared impd between files of the heavy lane ([#1803](https://github.com/zgeoff/nixie/issues/1803)) ([f0adae6](https://github.com/zgeoff/nixie/commit/f0adae6f14815fa00c87d076c56cca70ac2c124a))
* **verify:** match a turn's check to the latest owner message ([#1805](https://github.com/zgeoff/nixie/issues/1805)) ([908a588](https://github.com/zgeoff/nixie/commit/908a5889d4b8b638bf6dd9d75298dc3ed86b9341))


### Performance Improvements

* cut a refused tool call from 128 database queries to 34 ([415af27](https://github.com/zgeoff/nixie/commit/415af27acbd5c4d0c1672221086eaedfcd3b4cde))
* **policy:** read a snapshot's policy once per decision and keep it ([#1839](https://github.com/zgeoff/nixie/issues/1839)) ([7c2dcce](https://github.com/zgeoff/nixie/commit/7c2dcce63627cf61599fe9d315bfad144c723672))
* **test:** look the migrated-data template up once per worker ([234c4c9](https://github.com/zgeoff/nixie/commit/234c4c9ad2c3d7c8fb0c8fb85e8783407080f8f3))

## [0.144.0](https://github.com/zgeoff/nixie/compare/v0.143.0...v0.144.0) (2026-12-05)


### Features

* **memory:** delete the memory.export model tool ([#1768](https://github.com/zgeoff/nixie/issues/1768)) ([d8124a0](https://github.com/zgeoff/nixie/commit/d8124a0339cc211256f5c14dc5e5799ebf9001c8))
* **vault:** lock an entry behind a passkey prf output ([#1783](https://github.com/zgeoff/nixie/issues/1783)) ([ac3da4c](https://github.com/zgeoff/nixie/commit/ac3da4c4c80f618db4d2b7d190dfb513abfa8cbc))
* **vault:** open a locked entry with a fresh tap ([#1784](https://github.com/zgeoff/nixie/issues/1784)) ([c011188](https://github.com/zgeoff/nixie/commit/c0111888e6b05c477538ca15dcdde1b67ba97fef))
* **vault:** sign up, rotate and debug a fill ([#1781](https://github.com/zgeoff/nixie/issues/1781)) ([6cce7f5](https://github.com/zgeoff/nixie/commit/6cce7f5d3778bf485f585f9b9569496f690d3026))


### Bug Fixes

* **deps:** update cross-spawn to fix advisories ([#1787](https://github.com/zgeoff/nixie/issues/1787)) ([33e7f04](https://github.com/zgeoff/nixie/commit/33e7f04236694956bbba0cd84bf6a193c464d4c3))
* **deps:** update minimatch, ignore 1 unfixed advisory ([#1788](https://github.com/zgeoff/nixie/issues/1788)) ([80f5013](https://github.com/zgeoff/nixie/commit/80f501369e4654dd748f69e615c194f567349987))

## [0.143.0](https://github.com/zgeoff/nixie/compare/v0.142.0...v0.143.0) (2026-12-04)


### Features

* **approvals:** edit a mail card before approving and show its html ([#1776](https://github.com/zgeoff/nixie/issues/1776)) ([433f547](https://github.com/zgeoff/nixie/commit/433f547c6a29a1c5c766d2f50bb2b7b75ced9b7d))
* **vault:** keep account secrets in a vault with groups ([#1779](https://github.com/zgeoff/nixie/issues/1779)) ([813a17a](https://github.com/zgeoff/nixie/commit/813a17aebc3938f2b6db743a686825bd6c890637))
* **vault:** sign in to an account from the vault ([#1780](https://github.com/zgeoff/nixie/issues/1780)) ([84193c1](https://github.com/zgeoff/nixie/commit/84193c138892dd46d7efb8f7e85ef427a213886c))

## [0.142.0](https://github.com/zgeoff/nixie/compare/v0.141.0...v0.142.0) (2026-12-03)


### Features

* **memory:** rewrite the memory tools' descriptions ([#1752](https://github.com/zgeoff/nixie/issues/1752)) ([f83f4c4](https://github.com/zgeoff/nixie/commit/f83f4c4023693ad02fe6f8148e60b530b80b7fb5))
* **tools:** fill the owner's name into tool text at registration ([#1732](https://github.com/zgeoff/nixie/issues/1732)) ([2ec05a7](https://github.com/zgeoff/nixie/commit/2ec05a7c3b0382f109da58479a5de46fad4917dd))
* **tools:** rewrite every remaining tool's description and fields ([#1763](https://github.com/zgeoff/nixie/issues/1763)) ([852946e](https://github.com/zgeoff/nixie/commit/852946ecc52c531f16230790f61f395a73bbee45))
* **verify:** run each journey as one bash script ([#1720](https://github.com/zgeoff/nixie/issues/1720)) ([32afd56](https://github.com/zgeoff/nixie/commit/32afd56acd3a57319b4b29a3ef16da053aa5f323))
* **web:** show a code run's sandbox and grants on its approval card ([#1750](https://github.com/zgeoff/nixie/issues/1750)) ([79ae4e7](https://github.com/zgeoff/nixie/commit/79ae4e7146c603dbf82113727d9c81d0ea013903))


### Bug Fixes

* **channels:** skip deferred proposals and send no notice during a call ([#1753](https://github.com/zgeoff/nixie/issues/1753)) ([804c046](https://github.com/zgeoff/nixie/commit/804c0462217c760464e6106971ac15d79edd65a6))
* **conversation:** give outside-claude profiles tool search ([#1759](https://github.com/zgeoff/nixie/issues/1759)) ([1068aeb](https://github.com/zgeoff/nixie/commit/1068aeb80c68f78ace52a0a98dc1a857b4155fec))

## [0.141.0](https://github.com/zgeoff/nixie/compare/v0.140.0...v0.141.0) (2026-12-03)


### Features

* **policy:** give job runs their destinations and connection pins ([#1747](https://github.com/zgeoff/nixie/issues/1747)) ([c509396](https://github.com/zgeoff/nixie/commit/c509396faae6952071ad1bd4248532e62e91b644))

## [0.140.0](https://github.com/zgeoff/nixie/compare/v0.139.0...v0.140.0) (2026-12-02)


### Features

* **calls:** say a proposal needs approval instead of failing the call ([#1731](https://github.com/zgeoff/nixie/issues/1731)) ([9dd6456](https://github.com/zgeoff/nixie/commit/9dd6456209a9c2b92118abe2bb25ed1056e55e76))
* **pulumi-k8s:** let a caller make every kit resource wait ([#1736](https://github.com/zgeoff/nixie/issues/1736)) ([4752115](https://github.com/zgeoff/nixie/commit/4752115bd6f2f91160fff6738f8d0bf5c64061b6))
* **tools:** keep call.hang_up loaded in every session ([#1728](https://github.com/zgeoff/nixie/issues/1728)) ([88dd129](https://github.com/zgeoff/nixie/commit/88dd12931d2d54abc8d0d885d62f72c231c4b330))


### Bug Fixes

* **computer:** start the guest again after a sleep or a stop ([#1730](https://github.com/zgeoff/nixie/issues/1730)) ([db34b30](https://github.com/zgeoff/nixie/commit/db34b306192987d2bf96160b04825dd44dfb387e))

## [0.139.0](https://github.com/zgeoff/nixie/compare/v0.138.0...v0.139.0) (2026-12-02)


### Features

* **memory:** search the whole log by words and by meaning ([#1727](https://github.com/zgeoff/nixie/issues/1727)) ([f5d8917](https://github.com/zgeoff/nixie/commit/f5d891781d5abee2cf0afddaab1384445a853285))


### Bug Fixes

* **channels:** send every push through the proxy whatever no_proxy says ([#1717](https://github.com/zgeoff/nixie/issues/1717)) ([13c3f7b](https://github.com/zgeoff/nixie/commit/13c3f7bb9d1c56343b44ee6adb90102f850abd23))
* **pulumi-k8s:** drop the pods' token and run git-sync as cloud does ([#1722](https://github.com/zgeoff/nixie/issues/1722)) ([8d613e7](https://github.com/zgeoff/nixie/commit/8d613e79b28c29629bd736e19a25e51190a4733d))
* **pulumi-k8s:** pin backups to nixie's node, use short service name ([#1713](https://github.com/zgeoff/nixie/issues/1713)) ([1f637bb](https://github.com/zgeoff/nixie/commit/1f637bbe1620a1c7f7a0b8c379ca4b9bc34e2cc8))

## [0.138.0](https://github.com/zgeoff/nixie/compare/v0.137.0...v0.138.0) (2026-12-01)


### Features

* **channels:** send web push notices to the installed app ([#1703](https://github.com/zgeoff/nixie/issues/1703)) ([71c831a](https://github.com/zgeoff/nixie/commit/71c831a2894531e045b8e5ad5939477caa147ea0))
* **connectors:** let nix listen to a dropped audio file ([#1709](https://github.com/zgeoff/nixie/issues/1709)) ([c68082a](https://github.com/zgeoff/nixie/commit/c68082a96faec5efd39710990f68657ca7938cb3))
* **tools:** defer most tools and list each group in the prompt ([#1700](https://github.com/zgeoff/nixie/issues/1700)) ([49bef1d](https://github.com/zgeoff/nixie/commit/49bef1d67bdde02ff7b023022bf6bec2668a9ecc))
* **web:** add the admin page ([#1697](https://github.com/zgeoff/nixie/issues/1697)) ([8bfbb4e](https://github.com/zgeoff/nixie/commit/8bfbb4ea5e73cf054e21236b38667a7c56d6c745))


### Bug Fixes

* **computer:** clear another host's browser lock before launch ([#1710](https://github.com/zgeoff/nixie/issues/1710)) ([01543f8](https://github.com/zgeoff/nixie/commit/01543f811bc9f8644d38d2b81fd92b692f577f15))
* **credentials:** time provider requests on the injected clock ([#1708](https://github.com/zgeoff/nixie/issues/1708)) ([707140a](https://github.com/zgeoff/nixie/commit/707140a71721a2fa3b5737b5cf76e564a2c5b51b))

## [0.137.0](https://github.com/zgeoff/nixie/compare/v0.136.0...v0.137.0) (2026-12-01)


### ⚠ BREAKING CHANGES

* **mail:** read nix's mailbox through fastmail jmap ([#1694](https://github.com/zgeoff/nixie/issues/1694))

### Features

* **connectors:** share error codes and report connection_unavailable ([#1682](https://github.com/zgeoff/nixie/issues/1682)) ([5229327](https://github.com/zgeoff/nixie/commit/5229327397fb7c723bcdf43163170e74fb3246df))
* **drive:** ask for full drive access in place of the picker ([#1693](https://github.com/zgeoff/nixie/issues/1693)) ([f042fcf](https://github.com/zgeoff/nixie/commit/f042fcf81368f6227e2406e5166ee95a7acf2b19))
* **mail:** read nix's mailbox through fastmail jmap ([#1694](https://github.com/zgeoff/nixie/issues/1694)) ([298e5f2](https://github.com/zgeoff/nixie/commit/298e5f26912aab0a0de197a6563a77f7c8cae312))
* **notebook:** retire a note and unretire it ([fc44b63](https://github.com/zgeoff/nixie/commit/fc44b63229553aaebb47013a33bf8378da557b63))
* **server:** default the owner's name to your human ([#1655](https://github.com/zgeoff/nixie/issues/1655)) ([4b8f58c](https://github.com/zgeoff/nixie/commit/4b8f58c5f7751c2b6eef9cb114ecc54a17a04ef8))
* **web:** show approval cards as a dismissable toast ([#1678](https://github.com/zgeoff/nixie/issues/1678)) ([8b960cb](https://github.com/zgeoff/nixie/commit/8b960cb3435f8a4be8a43c23e4eab3017e5ae110))


### Bug Fixes

* **definitions:** say why a listed task definition is out of force ([93859ba](https://github.com/zgeoff/nixie/commit/93859bab1e83a549833a7a52ae9142ba3e5f3871))
* **deps:** update @zgeoff/std to v0.5.0 ([#1653](https://github.com/zgeoff/nixie/issues/1653)) ([7716645](https://github.com/zgeoff/nixie/commit/7716645ce5f8cface82100f0582eb49e69673ac4))
* **deps:** update cross-spawn, ignore 2 unfixed advisories ([#1628](https://github.com/zgeoff/nixie/issues/1628)) ([0add8e1](https://github.com/zgeoff/nixie/commit/0add8e113eb8e22526befc8f7e6c8cb992cdd14e))


### Performance Improvements

* **images:** slim the computer and render images ([#1688](https://github.com/zgeoff/nixie/issues/1688)) ([25ca9a7](https://github.com/zgeoff/nixie/commit/25ca9a77ea76c25cb84222b1a66ad182c68126a2))

## [0.136.0](https://github.com/zgeoff/nixie/compare/v0.135.0...v0.136.0) (2026-12-01)


### Features

* **mcp:** apply a changed tool to running tasks at the next step ([#1676](https://github.com/zgeoff/nixie/issues/1676)) ([813204c](https://github.com/zgeoff/nixie/commit/813204c53d735e99d0c51ed9891b6f472b11e279))
* **skills:** read vendored skills through an adapter ([#1663](https://github.com/zgeoff/nixie/issues/1663)) ([70aa65a](https://github.com/zgeoff/nixie/commit/70aa65ae145b2f76146d4531e9c0567752a412e0))
* **tasks:** withdraw a stopped task's open proposals ([#1668](https://github.com/zgeoff/nixie/issues/1668)) ([667b8b8](https://github.com/zgeoff/nixie/commit/667b8b8f61c62ba2c94b6f1c522c3b0a6a4c517c))


### Bug Fixes

* **verify:** install the headless shell that the browser driver starts ([74b1e26](https://github.com/zgeoff/nixie/commit/74b1e2669e9cee4659759e6f9d0b82b4070ec548))

## [0.135.0](https://github.com/zgeoff/nixie/compare/v0.134.0...v0.135.0) (2026-11-30)


### ⚠ BREAKING CHANGES

* **server:** keep spend and plan providers out of the core ([#1660](https://github.com/zgeoff/nixie/issues/1660))
* **server:** switch spend's procedures by config ([#1654](https://github.com/zgeoff/nixie/issues/1654))

### Features

* **memory:** read only the conversation in log.read by default ([#1604](https://github.com/zgeoff/nixie/issues/1604)) ([0f1240d](https://github.com/zgeoff/nixie/commit/0f1240d191af11b7ef2a158b79d3a88a1f6931e4))
* **server:** switch mail on with the mail config section ([#1630](https://github.com/zgeoff/nixie/issues/1630)) ([253479b](https://github.com/zgeoff/nixie/commit/253479bae936258e48b2ef85e8da4f4a5937a54a))
* **server:** switch spend's procedures by config ([#1654](https://github.com/zgeoff/nixie/issues/1654)) ([ecac404](https://github.com/zgeoff/nixie/commit/ecac404249bf6d1bc6027ec57dc0b8c28e217526))
* **web:** say the model provider keeps what nixie already sent ([#1664](https://github.com/zgeoff/nixie/issues/1664)) ([4486a2e](https://github.com/zgeoff/nixie/commit/4486a2e8ece144481e39e01177771bb2d3ddb3b0))


### Bug Fixes

* **api:** end open streams before the test server stops ([4f3f78a](https://github.com/zgeoff/nixie/commit/4f3f78a8d4222735fd7b66b29026815a2624d1c7))


### Performance Improvements

* **db:** start migration tests from a migrated template ([#1632](https://github.com/zgeoff/nixie/issues/1632)) ([45566ce](https://github.com/zgeoff/nixie/commit/45566ce96c6ca7a62e104801dfc5ed3137430f18))


### Code Refactoring

* **server:** keep spend and plan providers out of the core ([#1660](https://github.com/zgeoff/nixie/issues/1660)) ([07406c1](https://github.com/zgeoff/nixie/commit/07406c1b512634948486e7c085d131c5a188bb10))

## [0.134.0](https://github.com/zgeoff/nixie/compare/v0.133.0...v0.134.0) (2026-11-30)


### ⚠ BREAKING CHANGES

* **server:** switch coding by config ([#1629](https://github.com/zgeoff/nixie/issues/1629))
* **server:** switch mcp by config ([#1626](https://github.com/zgeoff/nixie/issues/1626))

### Features

* **server:** switch coding by config ([#1629](https://github.com/zgeoff/nixie/issues/1629)) ([f3a869d](https://github.com/zgeoff/nixie/commit/f3a869d1927f39fef20d842081f5b69909d89656))
* **server:** switch mcp by config ([#1626](https://github.com/zgeoff/nixie/issues/1626)) ([c529ad3](https://github.com/zgeoff/nixie/commit/c529ad32db7c2bc00b86638d72341afdd78c4dd3))

## [0.133.0](https://github.com/zgeoff/nixie/compare/v0.132.0...v0.133.0) (2026-11-29)


### Features

* **policy:** share one evidence window for typed places ([#1616](https://github.com/zgeoff/nixie/issues/1616)) ([f1bc053](https://github.com/zgeoff/nixie/commit/f1bc053e855b96fc1f5af97a0c2eacca81d5fd92))


### Bug Fixes

* **sessions:** tell a rebuilt or rerun turn where proposals stand ([#1619](https://github.com/zgeoff/nixie/issues/1619)) ([7b07918](https://github.com/zgeoff/nixie/commit/7b0791837df0a066cb7e0ced662b58594728f126))
* **verify:** check a verify command change with the sign-in journey ([#1613](https://github.com/zgeoff/nixie/issues/1613)) ([0887d9b](https://github.com/zgeoff/nixie/commit/0887d9b54136f43a47ee839fe9ef875dc8c7b945))
* **verify:** map each feature to the files it owns, with smoke journeys ([#1618](https://github.com/zgeoff/nixie/issues/1618)) ([eb78c94](https://github.com/zgeoff/nixie/commit/eb78c9449f50169257bff779bc4b11836b6e2cbb))


### Performance Improvements

* **test:** start each test writer on a copy of the migrated template ([#1614](https://github.com/zgeoff/nixie/issues/1614)) ([9a411fe](https://github.com/zgeoff/nixie/commit/9a411fe9086740709b9a394b147aa62c04e7d618))

## [0.132.0](https://github.com/zgeoff/nixie/compare/v0.131.1...v0.132.0) (2026-11-29)


### Features

* **backup:** check a restore each month and back up from compose ([#1603](https://github.com/zgeoff/nixie/issues/1603)) ([a92ab27](https://github.com/zgeoff/nixie/commit/a92ab27ab604f9dac85c6523230278534cd0f9e2))
* **memory:** fall back to keywords when the encoder fails on a query ([#1597](https://github.com/zgeoff/nixie/issues/1597)) ([4cc993d](https://github.com/zgeoff/nixie/commit/4cc993da8eefaef092e20a3fb39edf6531beec9b))
* **places:** add a places page and fold known contacts into places ([#1602](https://github.com/zgeoff/nixie/issues/1602)) ([9b7d269](https://github.com/zgeoff/nixie/commit/9b7d2692e2149b1d56fe967a8e119898d266efdf))
* **tasks:** wait on a proposal or a reply ([#1607](https://github.com/zgeoff/nixie/issues/1607)) ([7af52ad](https://github.com/zgeoff/nixie/commit/7af52ad9b420254ae37f1c438eed20292241a49b))


### Bug Fixes

* **tools:** stop logging unknown schema formats at startup ([#1611](https://github.com/zgeoff/nixie/issues/1611)) ([5231ad3](https://github.com/zgeoff/nixie/commit/5231ad302bdbbb8c3faafa28ca1dcea68106fee2))

## [0.131.1](https://github.com/zgeoff/nixie/compare/v0.131.0...v0.131.1) (2026-11-29)


### Bug Fixes

* **coding-atc:** read atc 9 session states ([#1601](https://github.com/zgeoff/nixie/issues/1601)) ([7ab2ac7](https://github.com/zgeoff/nixie/commit/7ab2ac7a3291c75b990578c96755d64b3e58e663))

## [0.131.0](https://github.com/zgeoff/nixie/compare/v0.130.0...v0.131.0) (2026-11-29)


### Features

* **rules:** list and resolve rule conflicts in the web client ([#1591](https://github.com/zgeoff/nixie/issues/1591)) ([576cf69](https://github.com/zgeoff/nixie/commit/576cf692859af67d4b8d302af6a94efae8263cd2))


### Bug Fixes

* **policy:** bound the work one rule condition can do ([#1590](https://github.com/zgeoff/nixie/issues/1590)) ([22f565c](https://github.com/zgeoff/nixie/commit/22f565cab5a9161c0e73d2a86c20defc01e8b4f0))

## [0.130.0](https://github.com/zgeoff/nixie/compare/v0.129.0...v0.130.0) (2026-11-28)


### Features

* **approvals:** show the message and tasks that led to a card ([#1569](https://github.com/zgeoff/nixie/issues/1569)) ([61fa06b](https://github.com/zgeoff/nixie/commit/61fa06b484e876d60d68a2d99495a9cec681718c))
* **memory:** add events lines for forgotten items, moments and messages ([#1584](https://github.com/zgeoff/nixie/issues/1584)) ([1d2cb60](https://github.com/zgeoff/nixie/commit/1d2cb60250fe3d82684b30c2510d6d6ba65e45c1))
* **memory:** withdraw a stopped task's open memory proposals ([#1586](https://github.com/zgeoff/nixie/issues/1586)) ([e03e4c6](https://github.com/zgeoff/nixie/commit/e03e4c6fb3eeb63b057e032ff301ebabcae9ed2c))
* **tools:** tell the model why a call was held, record card sightings ([#1587](https://github.com/zgeoff/nixie/issues/1587)) ([720dea0](https://github.com/zgeoff/nixie/commit/720dea05f82c7147e9d6f4d03f6c4e2ab587f573))


### Bug Fixes

* **verify:** flag each feature from the files its entries import ([#1581](https://github.com/zgeoff/nixie/issues/1581)) ([cd1e3eb](https://github.com/zgeoff/nixie/commit/cd1e3ebd075dd9b2f4e24b4ae229ec56f4e58954))

## [0.129.0](https://github.com/zgeoff/nixie/compare/v0.128.0...v0.129.0) (2026-11-28)


### Features

* **log:** expire tool results and helper notes after 365 days ([#1580](https://github.com/zgeoff/nixie/issues/1580)) ([959c071](https://github.com/zgeoff/nixie/commit/959c0717894282ba602c560af9ff872f3462b1c1))
* **log:** export the whole log as one readable sqlite file ([#1575](https://github.com/zgeoff/nixie/issues/1575)) ([e4a6edf](https://github.com/zgeoff/nixie/commit/e4a6edfff69f45dd5f4b23b4d6a64ba9839083a1))


### Bug Fixes

* **mcp:** show and log why a sign-in did not start ([#1579](https://github.com/zgeoff/nixie/issues/1579)) ([2f6953c](https://github.com/zgeoff/nixie/commit/2f6953cd31092ed1107fb76bef8032ab8ad2b305))

## [0.128.0](https://github.com/zgeoff/nixie/compare/v0.127.0...v0.128.0) (2026-11-28)


### Features

* **mcp:** expose a signed-in server's tools and ask only for calls ([#1573](https://github.com/zgeoff/nixie/issues/1573)) ([d3d74da](https://github.com/zgeoff/nixie/commit/d3d74da7f4fbc02a4ff0821e9fa27dd5c12e2af3))


### Bug Fixes

* **erasure:** keep late place acts of a forgotten record unreadable ([#1572](https://github.com/zgeoff/nixie/issues/1572)) ([aa83ec5](https://github.com/zgeoff/nixie/commit/aa83ec580d14d44e86fed219ac067db339780507))

## [0.127.0](https://github.com/zgeoff/nixie/compare/v0.126.0...v0.127.0) (2026-11-28)


### Features

* **connections:** pin a job's connections and report when one breaks ([#1561](https://github.com/zgeoff/nixie/issues/1561)) ([8b82930](https://github.com/zgeoff/nixie/commit/8b82930769efe7c31b08957e3848172f5b41fbb2))
* **connectors:** retry a failed connector call inside the call ([#1571](https://github.com/zgeoff/nixie/issues/1571)) ([77a71b4](https://github.com/zgeoff/nixie/commit/77a71b4d495dfd29c09cc8902e25bdcccf547006))
* **erasure:** forget records, images and resets on the runner ([#1570](https://github.com/zgeoff/nixie/issues/1570)) ([783b44b](https://github.com/zgeoff/nixie/commit/783b44bfae8713dd957af53d742b6c8f8663434f))
* **policy:** stop a task asking again for an action you declined ([#1567](https://github.com/zgeoff/nixie/issues/1567)) ([05b49a3](https://github.com/zgeoff/nixie/commit/05b49a3021b1fa5b46f1216f16c1355e0ceb63a0))
* **skills:** give job runs and workers their skills ([#1560](https://github.com/zgeoff/nixie/issues/1560)) ([a21822d](https://github.com/zgeoff/nixie/commit/a21822d8c99e1581e94fa4640a0338cf4c70ed26))
* **tasks:** make task run limits opt-in ([#1568](https://github.com/zgeoff/nixie/issues/1568)) ([c5bfdbf](https://github.com/zgeoff/nixie/commit/c5bfdbf9fc9f1f849e9dcb6282814410130d294b))


### Bug Fixes

* **definitions:** show a held definition with no next fire ([#1563](https://github.com/zgeoff/nixie/issues/1563)) ([741e60c](https://github.com/zgeoff/nixie/commit/741e60c91551656ead3143759c406accf06992c7))

## [0.126.0](https://github.com/zgeoff/nixie/compare/v0.125.0...v0.126.0) (2026-11-28)


### ⚠ BREAKING CHANGES

* **server:** switch search and images by config ([#1549](https://github.com/zgeoff/nixie/issues/1549))

### Features

* **policy:** trust a place from a card and propose, narrow, list places ([#1558](https://github.com/zgeoff/nixie/issues/1558)) ([b015751](https://github.com/zgeoff/nixie/commit/b015751308a7b0cb8678d8577a5b5b737e709427))
* **server:** switch search and images by config ([#1549](https://github.com/zgeoff/nixie/issues/1549)) ([f4e3781](https://github.com/zgeoff/nixie/commit/f4e37815d2a08ecb500066bc283a41eec6340d4f))


### Bug Fixes

* **computer:** keep the desktop disk across a release ([#1559](https://github.com/zgeoff/nixie/issues/1559)) ([a79b0e3](https://github.com/zgeoff/nixie/commit/a79b0e32587a787b39d62ed21d515834c4b4853f))
* **definitions:** ignore retired memory prompt keys with a warning ([#1547](https://github.com/zgeoff/nixie/issues/1547)) ([98c0d8c](https://github.com/zgeoff/nixie/commit/98c0d8cd5b091f4793efe021d51587c225fa1ebc))
* **tasks:** fire the next slot of a definition whose run failed ([#1550](https://github.com/zgeoff/nixie/issues/1550)) ([c3675f9](https://github.com/zgeoff/nixie/commit/c3675f9efbd5cbe805bd4a14b6b3a3fe7282b50f))

## [0.125.0](https://github.com/zgeoff/nixie/compare/v0.124.0...v0.125.0) (2026-11-27)


### Features

* **phone:** read the phone number and twilio ids from secrets ([#1546](https://github.com/zgeoff/nixie/issues/1546)) ([4cfacd5](https://github.com/zgeoff/nixie/commit/4cfacd55acbdd93e352fcf93a92600c82c71feed))
* **policy:** keep one directory of trusted places ([#1539](https://github.com/zgeoff/nixie/issues/1539)) ([1bbd173](https://github.com/zgeoff/nixie/commit/1bbd173bda665d270cbdb9e99a8426e3c3c2a430))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.330 ([#1541](https://github.com/zgeoff/nixie/issues/1541)) ([4f21d33](https://github.com/zgeoff/nixie/commit/4f21d33ae2e0c6af9fb80a9ea6e4e1d5a939427f))
* **policy:** release a held action when its ask is approved ([#1540](https://github.com/zgeoff/nixie/issues/1540)) ([8abce6e](https://github.com/zgeoff/nixie/commit/8abce6e306a5dee4d55c77f462ed36415b0dd600))
* **test:** answer atc's fleet api in the model api lane ([#1545](https://github.com/zgeoff/nixie/issues/1545)) ([56a15c5](https://github.com/zgeoff/nixie/commit/56a15c5c838a4a4347148b58eb4319e525718d1f))

## [0.124.0](https://github.com/zgeoff/nixie/compare/v0.123.0...v0.124.0) (2026-11-27)


### ⚠ BREAKING CHANGES

* **server:** switch calls and devices by config ([#1535](https://github.com/zgeoff/nixie/issues/1535))
* **coding:** the coding adapter calls the gateway's /rpc fleet API in place of its MCP tools, so it needs an atc-gateway of major 8.

### Features

* **coding:** reach atc through its typed fleet rpc ([#1536](https://github.com/zgeoff/nixie/issues/1536)) ([7dbadbd](https://github.com/zgeoff/nixie/commit/7dbadbd6b1821130bda7200f04784bbea6793e6d))
* **phone:** give the assistant a phone behind its switch ([#1533](https://github.com/zgeoff/nixie/issues/1533)) ([7d342cb](https://github.com/zgeoff/nixie/commit/7d342cb43c6bb0815076549d1fe32357e13e1aa6))
* **server:** switch calls and devices by config ([#1535](https://github.com/zgeoff/nixie/issues/1535)) ([62cb3e0](https://github.com/zgeoff/nixie/commit/62cb3e0bcb895af9b14e61b64c42081961a42ca1))


### Bug Fixes

* **coding:** rewrite the coding tool descriptions ([#1537](https://github.com/zgeoff/nixie/issues/1537)) ([794836c](https://github.com/zgeoff/nixie/commit/794836c0ff05dff24d18e9ccd5d92fd7cd385369))
* **sessions:** end cleanup waits at shutdown and keep an aborted reply ([#1532](https://github.com/zgeoff/nixie/issues/1532)) ([d57c65f](https://github.com/zgeoff/nixie/commit/d57c65fe6f6cbe925185dad72503d45a6903f5cf))
* **verify:** flag only the features a change can reach ([#1538](https://github.com/zgeoff/nixie/issues/1538)) ([26cc76b](https://github.com/zgeoff/nixie/commit/26cc76bc564f39f445ec3eae9b52644ceaf9f407))

## [0.123.0](https://github.com/zgeoff/nixie/compare/v0.122.0...v0.123.0) (2026-11-27)


### ⚠ BREAKING CHANGES

* **policy:** the first seed refuses a rules file that holds a rule with a `cel` key and no `note`. Add a note that says what the condition means before you upgrade.
* **server:** switch google by config ([#1529](https://github.com/zgeoff/nixie/issues/1529))

### Features

* **coding:** show a supervised session in the live view ([#1523](https://github.com/zgeoff/nixie/issues/1523)) ([0f23146](https://github.com/zgeoff/nixie/commit/0f23146d3cb241a449f82175f19f9abe005cd80b))
* **memory:** forget memory items through the erasure runner ([#1528](https://github.com/zgeoff/nixie/issues/1528)) ([f24c690](https://github.com/zgeoff/nixie/commit/f24c69056638752c76c04974c34bcc415cb07f09))
* **policy:** match rules on condition expressions ([#1525](https://github.com/zgeoff/nixie/issues/1525)) ([63f4ecf](https://github.com/zgeoff/nixie/commit/63f4ecf21754071bc900cbbed5abdbf53f0491a2))
* **prompt:** say the owner can interrupt a turn ([#1527](https://github.com/zgeoff/nixie/issues/1527)) ([9062be3](https://github.com/zgeoff/nixie/commit/9062be3315690702a16c22063aa68c8ffb841540))
* **server:** switch google by config ([#1529](https://github.com/zgeoff/nixie/issues/1529)) ([872c801](https://github.com/zgeoff/nixie/commit/872c8015a2802e7eb1af85c0d5a442d6808545b2))


### Bug Fixes

* **server:** test the queue-check wait without spawning nixie twice ([#1524](https://github.com/zgeoff/nixie/issues/1524)) ([e2f93e5](https://github.com/zgeoff/nixie/commit/e2f93e50637629ea0e8dbb29833764e8cb6e6b50))
* **verify:** finish the turn after a policy approval ([#1530](https://github.com/zgeoff/nixie/issues/1530)) ([1062e06](https://github.com/zgeoff/nixie/commit/1062e06b7ec72dafdde429a03e60b4b01c2e52dc))

## [0.122.0](https://github.com/zgeoff/nixie/compare/v0.121.0...v0.122.0) (2026-11-27)


### ⚠ BREAKING CHANGES

* **server:** switch the computer and the code tool by config ([#1522](https://github.com/zgeoff/nixie/issues/1522))
* **proposals:** give every proposal one lifecycle ([#1515](https://github.com/zgeoff/nixie/issues/1515))

### Features

* **devices:** make every signed-in client a device ([#1511](https://github.com/zgeoff/nixie/issues/1511)) ([2c34cf9](https://github.com/zgeoff/nixie/commit/2c34cf9781b1311caa0bdd2dbfc83776f5decf06))
* **proposals:** give every proposal one lifecycle ([#1515](https://github.com/zgeoff/nixie/issues/1515)) ([64e9b6b](https://github.com/zgeoff/nixie/commit/64e9b6b586614433f50828594ae5532cb302bf0c))
* **server:** add the feature switch parts and the leak checks ([#1513](https://github.com/zgeoff/nixie/issues/1513)) ([675db19](https://github.com/zgeoff/nixie/commit/675db1941a1834dc641a2d70b24f6ba03a44b95d))
* **server:** switch the computer and the code tool by config ([#1522](https://github.com/zgeoff/nixie/issues/1522)) ([e044e6b](https://github.com/zgeoff/nixie/commit/e044e6b5ba6202f94f0049e0a789928d0d135772))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.329 ([#1517](https://github.com/zgeoff/nixie/issues/1517)) ([a33383f](https://github.com/zgeoff/nixie/commit/a33383fc94f12d6eaa055ab769217582f1991ebe))
* **deps:** update @tanstack/react-start to v1.169.7 ([#1508](https://github.com/zgeoff/nixie/issues/1508)) ([338a1c8](https://github.com/zgeoff/nixie/commit/338a1c8df8c8b10b5a111b863ad36ea2790f82a6))
* **evals:** keep the gpt-live test out of the sdk contract lane ([#1520](https://github.com/zgeoff/nixie/issues/1520)) ([84c3d2b](https://github.com/zgeoff/nixie/commit/84c3d2b88fd7ce35e9606509836b1d646199bde7))
* **web:** wait for the connection page to settle before the forget click ([#1516](https://github.com/zgeoff/nixie/issues/1516)) ([fd52d45](https://github.com/zgeoff/nixie/commit/fd52d45c8416c72daa30218a7cfbc3bf4e77b0c1))

## [0.121.0](https://github.com/zgeoff/nixie/compare/v0.120.0...v0.121.0) (2026-11-26)


### ⚠ BREAKING CHANGES

* **spend:** limit model spend per provider ([#1507](https://github.com/zgeoff/nixie/issues/1507))
* **tasks:** meter task and worker runs by the gateway's count ([#1498](https://github.com/zgeoff/nixie/issues/1498))
* **mcp:** proxy the tools of outside mcp servers ([#1494](https://github.com/zgeoff/nixie/issues/1494))

### Features

* **calls:** add the gpt-live speech adapter ([#1492](https://github.com/zgeoff/nixie/issues/1492)) ([c26c08f](https://github.com/zgeoff/nixie/commit/c26c08f6214b4f89ed2be1133b21ebe148c72f30))
* **connectors:** add the calendar and drive tools ([#1506](https://github.com/zgeoff/nixie/issues/1506)) ([15e7222](https://github.com/zgeoff/nixie/commit/15e722291454362c86e4072fe11e8bdef1745716))
* **devices:** add approved packages and declared fetches to pages ([#1491](https://github.com/zgeoff/nixie/issues/1491)) ([5aa6a14](https://github.com/zgeoff/nixie/commit/5aa6a14c04ec449874abd437cf92a195c5aee79c))
* **gmail:** poll for new mail and wake a task when a wake rule matches ([#1502](https://github.com/zgeoff/nixie/issues/1502)) ([b161e33](https://github.com/zgeoff/nixie/commit/b161e33fdb50c7e4097154c3efc527cdf0a5c338))
* **mcp:** add the servers page, guide and journey ([#1504](https://github.com/zgeoff/nixie/issues/1504)) ([e63835b](https://github.com/zgeoff/nixie/commit/e63835bc686c3e7de5e4f127346cf172b45bbe65))
* **mcp:** proxy the tools of outside mcp servers ([#1494](https://github.com/zgeoff/nixie/issues/1494)) ([09b122b](https://github.com/zgeoff/nixie/commit/09b122b916db13413683e299e9ac0241f271dc1e))
* **spend:** limit model spend per provider ([#1507](https://github.com/zgeoff/nixie/issues/1507)) ([a6bc59a](https://github.com/zgeoff/nixie/commit/a6bc59a18c0d8735f3d05f0bb61fcaae465cdb4e))
* **tasks:** meter task and worker runs by the gateway's count ([#1498](https://github.com/zgeoff/nixie/issues/1498)) ([10499a6](https://github.com/zgeoff/nixie/commit/10499a63813cea06e19b1d082f019fca934f855f))
* **web:** add the call screen and reconnect a live call ([#1505](https://github.com/zgeoff/nixie/issues/1505)) ([0187066](https://github.com/zgeoff/nixie/commit/01870665713b15ed199bca780a88af723f952e7a))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.328 ([#1495](https://github.com/zgeoff/nixie/issues/1495)) ([c302d32](https://github.com/zgeoff/nixie/commit/c302d32fcb0a6e480784919a9a91b7d3c000bc34))
* **deps:** update @tanstack/react-start to v1.169.6 ([#1499](https://github.com/zgeoff/nixie/issues/1499)) ([ae066f3](https://github.com/zgeoff/nixie/commit/ae066f3bf6a94b84ad25c9393c7d644d561cfe96))
* remove the causes of five flaky tests on main ([#1500](https://github.com/zgeoff/nixie/issues/1500)) ([48a6e71](https://github.com/zgeoff/nixie/commit/48a6e7153cd8bf9c1a3991957aa7d4c55d9b8d3b))
* **verify:** bring the verify skill under its word limit ([#1509](https://github.com/zgeoff/nixie/issues/1509)) ([edf4993](https://github.com/zgeoff/nixie/commit/edf4993c51ecf206ce9dd3149c7670f61bcdb807))

## [0.120.0](https://github.com/zgeoff/nixie/compare/v0.119.0...v0.120.0) (2026-11-26)


### ⚠ BREAKING CHANGES

* **budgets:** add the spend ledger and one source for each price ([#1476](https://github.com/zgeoff/nixie/issues/1476))

### Features

* **budgets:** add the spend ledger and one source for each price ([#1476](https://github.com/zgeoff/nixie/issues/1476)) ([384aa1d](https://github.com/zgeoff/nixie/commit/384aa1dcdaa3187f10102fbf4a4c1eb4652bd49c))
* **calls:** add the calls module on a fake speech layer ([#1479](https://github.com/zgeoff/nixie/issues/1479)) ([b6b13bc](https://github.com/zgeoff/nixie/commit/b6b13bc1b9248541b9bc761d6ddfd3753748f6a5))
* **coding:** start coding sessions from their own coding.start tool ([#1482](https://github.com/zgeoff/nixie/issues/1482)) ([ca86628](https://github.com/zgeoff/nixie/commit/ca8662802272964c72c21ee21c7487b20d05654b))
* **connectors:** add the gmail tools to the google connector ([#1489](https://github.com/zgeoff/nixie/issues/1489)) ([e2b800b](https://github.com/zgeoff/nixie/commit/e2b800be1af2a7eea689b52e96aaa4f16d60ce0a))

## [0.119.0](https://github.com/zgeoff/nixie/compare/v0.118.0...v0.119.0) (2026-11-25)


### Features

* **connections:** add credential storage and the google connector ([#1472](https://github.com/zgeoff/nixie/issues/1472)) ([8a09522](https://github.com/zgeoff/nixie/commit/8a09522ec0dc100b36dbd9a302aca6f98c8445cc))
* **devices:** show a sealed page in a device region ([#1485](https://github.com/zgeoff/nixie/issues/1485)) ([a65696a](https://github.com/zgeoff/nixie/commit/a65696a7657cb351d45234be0d16612b4871de9e))
* **mail:** add the assistant's own mailbox and mail wake rules ([#1486](https://github.com/zgeoff/nixie/issues/1486)) ([4439545](https://github.com/zgeoff/nixie/commit/44395450d111e1caedadc26e26131e5d9b252ad7))

## [0.118.0](https://github.com/zgeoff/nixie/compare/v0.117.0...v0.118.0) (2026-11-25)


### Features

* **coding:** add the coding session runner with a fake adapter ([#1471](https://github.com/zgeoff/nixie/issues/1471)) ([28e8d79](https://github.com/zgeoff/nixie/commit/28e8d7910e7c9d9a93eb54d3ebb05a4e87c278fc))
* **computer:** hand back every tab, and copy and paste in a take-over ([#1454](https://github.com/zgeoff/nixie/issues/1454)) ([518eabd](https://github.com/zgeoff/nixie/commit/518eabdc15795610c2f0011f4e34db817d9033c9))
* **devices:** preview a device screen in a render sandbox ([#1477](https://github.com/zgeoff/nixie/issues/1477)) ([3684e8f](https://github.com/zgeoff/nixie/commit/3684e8feeb3d8514e4adf13c059cc799b918b8ed))
* **passkey:** let one tap cover ten minutes on the same browser ([#1475](https://github.com/zgeoff/nixie/issues/1475)) ([bcf47f7](https://github.com/zgeoff/nixie/commit/bcf47f7c8edeabcfd8da2d9a42336b5372c33158))

## [0.117.0](https://github.com/zgeoff/nixie/compare/v0.116.0...v0.117.0) (2026-11-25)


### Features

* **credentials:** add credential bindings, token exchange and refresh ([#1468](https://github.com/zgeoff/nixie/issues/1468)) ([9575109](https://github.com/zgeoff/nixie/commit/9575109a6d4f55db13e6bbad15993d8b7350cc5f))


### Bug Fixes

* **web:** disable the menu button until the page hydrates ([#1464](https://github.com/zgeoff/nixie/issues/1464)) ([583d659](https://github.com/zgeoff/nixie/commit/583d659d1059c0eedeeeed20c7ff1ccbeac1bf28))

## [0.116.0](https://github.com/zgeoff/nixie/compare/v0.115.0...v0.116.0) (2026-11-25)


### Features

* **credentials:** resolve every credential through one store ([#1456](https://github.com/zgeoff/nixie/issues/1456)) ([c9e303c](https://github.com/zgeoff/nixie/commit/c9e303c766c4c5ac9575f384ab911a0813374cfb))
* **devices:** save and restore device layouts on larger grids ([#1465](https://github.com/zgeoff/nixie/issues/1465)) ([478bbca](https://github.com/zgeoff/nixie/commit/478bbca0649209bc21f814c5a39a958b0acb3020))

## [0.115.0](https://github.com/zgeoff/nixie/compare/v0.114.0...v0.115.0) (2026-11-25)


### Features

* **live:** one live stream per tab with topics and presence ([#1453](https://github.com/zgeoff/nixie/issues/1453)) ([27e74b2](https://github.com/zgeoff/nixie/commit/27e74b28334f32d3d4796701e3d32c213d72acac))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.327 ([#1455](https://github.com/zgeoff/nixie/issues/1455)) ([fdbe792](https://github.com/zgeoff/nixie/commit/fdbe792df5cc17d629b8c90efd44b4d342c10410))

## [0.114.0](https://github.com/zgeoff/nixie/compare/v0.113.0...v0.114.0) (2026-11-24)


### Features

* **computer:** add ffmpeg and imagemagick to the terminal ([#1452](https://github.com/zgeoff/nixie/issues/1452)) ([0c5e2a1](https://github.com/zgeoff/nixie/commit/0c5e2a1785929e94dabb99117f8a733d20f207f3))
* **conversation:** tell the assistant when nixie was down ([#1449](https://github.com/zgeoff/nixie/issues/1449)) ([9d874fa](https://github.com/zgeoff/nixie/commit/9d874fa3615289d6a96caac592f46eb63bf4c40f))
* **erasure:** run every note and moment forget through one runner ([#1451](https://github.com/zgeoff/nixie/issues/1451)) ([d84e837](https://github.com/zgeoff/nixie/commit/d84e83786442162c6367e853dcb0eb51ee1ab458))
* **memory:** show related memory after a reminder, task or skill is set ([#1446](https://github.com/zgeoff/nixie/issues/1446)) ([efab547](https://github.com/zgeoff/nixie/commit/efab547fc62c859184c0f99c9a5442c459df931e))


### Bug Fixes

* **computer:** give the shell its own process list ([#1448](https://github.com/zgeoff/nixie/issues/1448)) ([0edf3d2](https://github.com/zgeoff/nixie/commit/0edf3d2310582dfa26399254371f1e542e9bbf56))

## [0.113.0](https://github.com/zgeoff/nixie/compare/v0.112.0...v0.113.0) (2026-11-24)


### Features

* **computer:** navigate and reload a tab, with clearer browser refusals ([#1447](https://github.com/zgeoff/nixie/issues/1447)) ([8ac7bea](https://github.com/zgeoff/nixie/commit/8ac7bea4c791df4513d583783361e301c0c335d3))
* **images:** list the image profiles and their models in image.draw ([#1445](https://github.com/zgeoff/nixie/issues/1445)) ([fb3c5c5](https://github.com/zgeoff/nixie/commit/fb3c5c5c6c60ad8464fffee52b2f6799086db7d9))
* **policy:** allow computer.take_back in the starter rules ([#1441](https://github.com/zgeoff/nixie/issues/1441)) ([0d63555](https://github.com/zgeoff/nixie/commit/0d6355562e026f5309bc2bc3756291d6cf054dfa))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.326 ([#1005](https://github.com/zgeoff/nixie/issues/1005)) ([c828a09](https://github.com/zgeoff/nixie/commit/c828a09b8ceacb493c87ef03c15bab0e80bb6154))
* **deps:** update tanstack-query monorepo to v5.108.0 ([#1443](https://github.com/zgeoff/nixie/issues/1443)) ([d3c439c](https://github.com/zgeoff/nixie/commit/d3c439c4b4bc74ba3d5ae5a549adc661cb90ba53))

## [0.112.0](https://github.com/zgeoff/nixie/compare/v0.111.0...v0.112.0) (2026-11-24)


### Features

* **images:** pin every guest base by digest and budget image sizes ([#1434](https://github.com/zgeoff/nixie/issues/1434)) ([f88208e](https://github.com/zgeoff/nixie/commit/f88208e88ebb160ff935a4869218c515a869bfd5))

## [0.111.0](https://github.com/zgeoff/nixie/compare/v0.110.0...v0.111.0) (2026-11-24)


### Features

* **tasks:** add one gate for every hold on a task ([#1432](https://github.com/zgeoff/nixie/issues/1432)) ([8a5ec07](https://github.com/zgeoff/nixie/commit/8a5ec07d08cb7eef70cf9ea4420e00de974e979b))

## [0.110.0](https://github.com/zgeoff/nixie/compare/v0.109.0...v0.110.0) (2026-11-23)


### Features

* **definitions:** accept the self-note grant in task.define and ask ([#1431](https://github.com/zgeoff/nixie/issues/1431)) ([ae896d8](https://github.com/zgeoff/nixie/commit/ae896d895bfcb3bc7fac6e06929db6c01946aee5))

## [0.109.0](https://github.com/zgeoff/nixie/compare/v0.108.0...v0.109.0) (2026-11-23)


### Features

* **memory:** let a task definition grant self-note writes ([#1423](https://github.com/zgeoff/nixie/issues/1423)) ([8cde46f](https://github.com/zgeoff/nixie/commit/8cde46fbdbd7e65d9617b53de8c6c98e46a83c2f))

## [0.108.0](https://github.com/zgeoff/nixie/compare/v0.107.0...v0.108.0) (2026-11-23)


### Features

* **sessions:** fence memory item text and share one fence helper ([#1422](https://github.com/zgeoff/nixie/issues/1422)) ([dd2b0eb](https://github.com/zgeoff/nixie/commit/dd2b0ebc037c59bca4f93cadd5965e7271e6cca7))

## [0.107.0](https://github.com/zgeoff/nixie/compare/v0.106.0...v0.107.0) (2026-11-23)


### Features

* **devices:** add device layouts, regions and live values ([#1408](https://github.com/zgeoff/nixie/issues/1408)) ([0f338e5](https://github.com/zgeoff/nixie/commit/0f338e565a5860bf24dcee240670492f3a6c51ce))

## [0.106.0](https://github.com/zgeoff/nixie/compare/v0.105.1...v0.106.0) (2026-11-23)


### Features

* **computer:** add handover tools, ask records and captcha checks ([#1406](https://github.com/zgeoff/nixie/issues/1406)) ([2be40ab](https://github.com/zgeoff/nixie/commit/2be40ab52037bc34e81df046714026fc235ff89b))

## [0.105.1](https://github.com/zgeoff/nixie/compare/v0.105.0...v0.105.1) (2026-11-23)


### Bug Fixes

* **deps:** update patch updates ([#1120](https://github.com/zgeoff/nixie/issues/1120)) ([57751f6](https://github.com/zgeoff/nixie/commit/57751f6f79ea1be5b66f836caa593a18a10fb7cb))
* **model-gateway:** stop charging a stream that only carried an error ([#1409](https://github.com/zgeoff/nixie/issues/1409)) ([66696f7](https://github.com/zgeoff/nixie/commit/66696f7a51916aa9b05ad94ca5fdd236261d7c05))

## [0.105.0](https://github.com/zgeoff/nixie/compare/v0.104.0...v0.105.0) (2026-11-23)


### Features

* **memory:** fold sub-topics first and re-file with memory.retopic ([#1403](https://github.com/zgeoff/nixie/issues/1403)) ([58318b4](https://github.com/zgeoff/nixie/commit/58318b47f088de69d55e54b70c8e770f25c9a9e7))
* **notebook:** let the assistant forget her own notes ([#1395](https://github.com/zgeoff/nixie/issues/1395)) ([993a205](https://github.com/zgeoff/nixie/commit/993a20504aebd03374760c48e44c95e4816a3d91))


### Bug Fixes

* **definitions:** skip an export the repo already holds ([#1405](https://github.com/zgeoff/nixie/issues/1405)) ([86a6f04](https://github.com/zgeoff/nixie/commit/86a6f04d19d26b2fa41c612f2b6272d8472fc17f))
* **definitions:** write rule files the repo's formatter accepts ([#1401](https://github.com/zgeoff/nixie/issues/1401)) ([f72ac59](https://github.com/zgeoff/nixie/commit/f72ac5972af0e1d271437dbaa5a2b04d7b8f748a))

## [0.104.0](https://github.com/zgeoff/nixie/compare/v0.103.0...v0.104.0) (2026-11-23)


### Features

* **definitions:** sign the skill export in with a github app ([#1396](https://github.com/zgeoff/nixie/issues/1396)) ([58a076a](https://github.com/zgeoff/nixie/commit/58a076a4f09b0cc82bee836eda987c72f72c37b6))
* **memory:** show memory usage and skip this session's writes ([#1398](https://github.com/zgeoff/nixie/issues/1398)) ([f716f8b](https://github.com/zgeoff/nixie/commit/f716f8b67333d7f814f85bd1c11d60848eda7ce8))

## [0.103.0](https://github.com/zgeoff/nixie/compare/v0.102.0...v0.103.0) (2026-11-23)


### Features

* **computer:** take over the computer and hand it back ([#1390](https://github.com/zgeoff/nixie/issues/1390)) ([d601236](https://github.com/zgeoff/nixie/commit/d601236c6ba8ffb2ce80098925824700b1c9c7b6))

## [0.102.0](https://github.com/zgeoff/nixie/compare/v0.101.0...v0.102.0) (2026-11-22)


### Features

* **reminders:** let a task list reminders ([#1387](https://github.com/zgeoff/nixie/issues/1387)) ([f958bec](https://github.com/zgeoff/nixie/commit/f958bec86955288ae40b250b236f8bc9c28d1256))

## [0.101.0](https://github.com/zgeoff/nixie/compare/v0.100.0...v0.101.0) (2026-11-22)


### Features

* **devices:** let a signed-in browser be a device ([#1385](https://github.com/zgeoff/nixie/issues/1385)) ([24c42e5](https://github.com/zgeoff/nixie/commit/24c42e56d3da01a3c030d359c0befa3012f89dd4))

## [0.100.0](https://github.com/zgeoff/nixie/compare/v0.99.0...v0.100.0) (2026-11-22)


### Features

* **web:** add the notebook's read-only pages ([#1382](https://github.com/zgeoff/nixie/issues/1382)) ([61ec15f](https://github.com/zgeoff/nixie/commit/61ec15f131602c41a82cf0a26f215afca3b0a5d7))

## [0.99.0](https://github.com/zgeoff/nixie/compare/v0.98.0...v0.99.0) (2026-11-22)


### Features

* **computer:** watch the desktop live from the web client ([#1381](https://github.com/zgeoff/nixie/issues/1381)) ([1f73d8e](https://github.com/zgeoff/nixie/commit/1f73d8eea44899eb6713e1c87606957e89d275f0))

## [0.98.0](https://github.com/zgeoff/nixie/compare/v0.97.0...v0.98.0) (2026-11-22)


### Features

* **connectors:** take a stored image as a code run input file ([#1378](https://github.com/zgeoff/nixie/issues/1378)) ([28e7289](https://github.com/zgeoff/nixie/commit/28e728928d6501a65e35e2aa148fe580d9a7288d))

## [0.97.0](https://github.com/zgeoff/nixie/compare/v0.96.0...v0.97.0) (2026-11-22)


### Features

* **computer:** add the screenshot and screen tools ([#1370](https://github.com/zgeoff/nixie/issues/1370)) ([06dc0de](https://github.com/zgeoff/nixie/commit/06dc0de134129e35449bf6060962648acf944bba))
* **web:** add the images page ([#1374](https://github.com/zgeoff/nixie/issues/1374)) ([1fd6e29](https://github.com/zgeoff/nixie/commit/1fd6e2950c86a6663bb66d41c7ec5a384c1e69b4))


### Bug Fixes

* **tasks:** claim again at once when a claim outlasts its poll ([#1373](https://github.com/zgeoff/nixie/issues/1373)) ([bfdc7a4](https://github.com/zgeoff/nixie/commit/bfdc7a481b552828c12d2e4eb15e3efba6bc1da9))
* **web:** trim the whitespace around a sent message ([#1377](https://github.com/zgeoff/nixie/issues/1377)) ([17f5e0e](https://github.com/zgeoff/nixie/commit/17f5e0eae0e7610db3d1402e87897fd7e797c873))

## [0.96.0](https://github.com/zgeoff/nixie/compare/v0.95.0...v0.96.0) (2026-11-22)


### Features

* **computer:** run the browser and shell in one desktop sandbox ([#1364](https://github.com/zgeoff/nixie/issues/1364)) ([3a8446d](https://github.com/zgeoff/nixie/commit/3a8446d4766122192d8a1817defc99d60c76a725))

## [0.95.0](https://github.com/zgeoff/nixie/compare/v0.94.0...v0.95.0) (2026-11-22)


### Features

* **actions:** wake the task once per approved action, with its outcome ([#1353](https://github.com/zgeoff/nixie/issues/1353)) ([f170663](https://github.com/zgeoff/nixie/commit/f170663d0699ed26aa4b32d13eac937b679fc7e7))
* **computer:** rename the browser tools and add browser_scroll ([#1356](https://github.com/zgeoff/nixie/issues/1356)) ([a7cc07e](https://github.com/zgeoff/nixie/commit/a7cc07e10d6e0e58fc6975f34a99e277c09c9f4b))
* **notebook:** add the notebook module, its tools and forgetting ([#1355](https://github.com/zgeoff/nixie/issues/1355)) ([96ec2b2](https://github.com/zgeoff/nixie/commit/96ec2b263159eac00ef2d880fabf97ad67890c0a))
* **policy:** let read-only shell commands run without asking ([#1358](https://github.com/zgeoff/nixie/issues/1358)) ([04173d4](https://github.com/zgeoff/nixie/commit/04173d4d72c93cf34ad11066ed5f205e1b89fe21))
* **sessions:** say how late a reminder fired in its message ([#1351](https://github.com/zgeoff/nixie/issues/1351)) ([06a2a91](https://github.com/zgeoff/nixie/commit/06a2a91de6f99bddadfdfe0c02cbdc9482da0a4b))


### Bug Fixes

* **code:** let file.send send an image ([#1361](https://github.com/zgeoff/nixie/issues/1361)) ([6523b4b](https://github.com/zgeoff/nixie/commit/6523b4b0abac7e03a5a054062619ab7845646f8e))
* **computer:** run the assistant's browser in the configured time zone ([#1352](https://github.com/zgeoff/nixie/issues/1352)) ([9a6f4c6](https://github.com/zgeoff/nixie/commit/9a6f4c663eea1c61dad3c0f63d63a3150c39255f))
* **deps:** update playwright-core to v1.65.0 ([#1003](https://github.com/zgeoff/nixie/issues/1003)) ([3a40293](https://github.com/zgeoff/nixie/commit/3a4029389af869f7a8c221797dd557a871434199))

## [0.94.0](https://github.com/zgeoff/nixie/compare/v0.93.0...v0.94.0) (2026-11-22)


### Features

* **computer:** give the assistant a browser and a shell ([#1338](https://github.com/zgeoff/nixie/issues/1338)) ([1b86cd5](https://github.com/zgeoff/nixie/commit/1b86cd5bb3fd0fb9e3ac78db4c9b11b03c449e21))

## [0.93.0](https://github.com/zgeoff/nixie/compare/v0.92.0...v0.93.0) (2026-11-21)


### Features

* **devices:** put pictures and markdown on a device screen ([#1333](https://github.com/zgeoff/nixie/issues/1333)) ([6c758f7](https://github.com/zgeoff/nixie/commit/6c758f7208898b53b667a600c4c3db78a385e2fe))

## [0.92.0](https://github.com/zgeoff/nixie/compare/v0.91.0...v0.92.0) (2026-11-21)


### Features

* **verify:** add a drawing journey on a stubbed image provider ([#1327](https://github.com/zgeoff/nixie/issues/1327)) ([3219958](https://github.com/zgeoff/nixie/commit/3219958af45329a0dc49ddc8fd2fa79e896ec330))


### Bug Fixes

* **verify:** report a preview checkout with no commit as environment ([#1335](https://github.com/zgeoff/nixie/issues/1335)) ([1ccb9fa](https://github.com/zgeoff/nixie/commit/1ccb9fa856775d484013974768101fe79acd932e))

## [0.91.0](https://github.com/zgeoff/nixie/compare/v0.90.0...v0.91.0) (2026-11-21)


### Features

* **images:** draw and edit pictures in passes ([#1320](https://github.com/zgeoff/nixie/issues/1320)) ([a6224dc](https://github.com/zgeoff/nixie/commit/a6224dc722b95cbcaff8ee4c6619bc549dbb1a30))
* **verify:** upload evidence from the local and preview targets ([#1318](https://github.com/zgeoff/nixie/issues/1318)) ([7ee5e97](https://github.com/zgeoff/nixie/commit/7ee5e97d8d7daeb5ea3f4bb74c58bfe051ff02f7))


### Bug Fixes

* **deps:** update @zgeoff/std to v0.4.5 ([#1313](https://github.com/zgeoff/nixie/issues/1313)) ([16d6c5c](https://github.com/zgeoff/nixie/commit/16d6c5c1190d789200c85ccb24a2957c1974c862))

## [0.90.0](https://github.com/zgeoff/nixie/compare/v0.89.0...v0.90.0) (2026-11-21)


### Features

* **prompts:** cue the tools at the point of use ([#1299](https://github.com/zgeoff/nixie/issues/1299)) ([9c7ca98](https://github.com/zgeoff/nixie/commit/9c7ca98d36e3065430eb5979f76dfc6c3c14d80f))
* **reminders:** add flexible schedules with hours, snooze and skip ([#1307](https://github.com/zgeoff/nixie/issues/1307)) ([dc1b392](https://github.com/zgeoff/nixie/commit/dc1b392068e955474379fca49aa38c7bd59de628))


### Bug Fixes

* **actions:** mark an approved call that its tool refuses as failed ([#1300](https://github.com/zgeoff/nixie/issues/1300)) ([e420304](https://github.com/zgeoff/nixie/commit/e420304a297e252c3219fb381a2a784b14428e2d))

## [0.89.0](https://github.com/zgeoff/nixie/compare/v0.88.0...v0.89.0) (2026-11-21)


### Features

* **memory:** let a self-note run to 6,000 characters ([#1295](https://github.com/zgeoff/nixie/issues/1295)) ([adcd52c](https://github.com/zgeoff/nixie/commit/adcd52cc199d353fdc2ee7cb9ffe1ed8a8fa51af))
* **prompts:** carry the assistant's own positions through compaction ([#1290](https://github.com/zgeoff/nixie/issues/1290)) ([dd82beb](https://github.com/zgeoff/nixie/commit/dd82beb1f07db5f25d10de05e662976a9af119f5))
* **sessions:** show the gaps since the last turn and the owner's last message ([#1298](https://github.com/zgeoff/nixie/issues/1298)) ([886eab2](https://github.com/zgeoff/nixie/commit/886eab20d6fc07ecf17446cd6207b221c8995c5e))


### Bug Fixes

* **memory:** keep a phrase search going past an empty log page ([#1291](https://github.com/zgeoff/nixie/issues/1291)) ([b4a6109](https://github.com/zgeoff/nixie/commit/b4a6109ec4317992cfed39a6b5dee456af855782))
* **memory:** let two moment links land in parallel ([#1292](https://github.com/zgeoff/nixie/issues/1292)) ([49b8edf](https://github.com/zgeoff/nixie/commit/49b8edf55e064b85e95db28c5be29d0a83098f8c))

## [0.88.0](https://github.com/zgeoff/nixie/compare/v0.87.0...v0.88.0) (2026-11-21)


### Features

* **sessions:** cut a model call for an owner message ([#1285](https://github.com/zgeoff/nixie/issues/1285)) ([2415553](https://github.com/zgeoff/nixie/commit/24155535d780000290e4cb58cc342a9b6af99955))


### Bug Fixes

* **tools:** say how far over a length limit an argument runs ([#1289](https://github.com/zgeoff/nixie/issues/1289)) ([24fabf1](https://github.com/zgeoff/nixie/commit/24fabf1365e7e2174771cf2461ce406bd524776d))

## [0.87.0](https://github.com/zgeoff/nixie/compare/v0.86.0...v0.87.0) (2026-11-20)


### Features

* **prompts:** tell the model which text reaches the owner ([#1277](https://github.com/zgeoff/nixie/issues/1277)) ([93b5cc0](https://github.com/zgeoff/nixie/commit/93b5cc0e62984ec0e47e286576a6e3a13b3c174f))
* **sessions:** show each model reply live and void lost ones ([#1281](https://github.com/zgeoff/nixie/issues/1281)) ([404eb30](https://github.com/zgeoff/nixie/commit/404eb309609f915cdcf00607aeb2c8670ddd1046))
* **web:** split a step around messages and show voided replies ([#1279](https://github.com/zgeoff/nixie/issues/1279)) ([909994c](https://github.com/zgeoff/nixie/commit/909994cf5757938922d45de5964a03928cea1fa5))


### Bug Fixes

* **sessions:** end a silent turn without another model call ([#1276](https://github.com/zgeoff/nixie/issues/1276)) ([f335c8a](https://github.com/zgeoff/nixie/commit/f335c8a209821001e8e587fcd53920f172fb1ee4))

## [0.86.0](https://github.com/zgeoff/nixie/compare/v0.85.0...v0.86.0) (2026-11-19)


### Features

* **model-gateway:** log the usage of each counted reply ([#1271](https://github.com/zgeoff/nixie/issues/1271)) ([09bfc82](https://github.com/zgeoff/nixie/commit/09bfc82868ee0faaba08d65e3e5dd9ce015e2b74))


### Bug Fixes

* **definitions:** give definition task runs the tools they name ([#1274](https://github.com/zgeoff/nixie/issues/1274)) ([804601e](https://github.com/zgeoff/nixie/commit/804601ece69de028493ecc63ef7cc28e3603c15d))
* **deps:** update @zgeoff/std to v0.4.4 ([#1246](https://github.com/zgeoff/nixie/issues/1246)) ([814b703](https://github.com/zgeoff/nixie/commit/814b7038fe24ec3a2769e482883f0036d591c28b))

## [0.85.0](https://github.com/zgeoff/nixie/compare/v0.84.1...v0.85.0) (2026-11-19)


### Features

* **codex:** measure the codex request and turn off its unasked text ([#1259](https://github.com/zgeoff/nixie/issues/1259)) ([72283c9](https://github.com/zgeoff/nixie/commit/72283c98f0e7b23d3092211aa1f006cb508e3c95))
* **definitions:** apply the definitions repo's widenings at seed ([#1260](https://github.com/zgeoff/nixie/issues/1260)) ([f77394a](https://github.com/zgeoff/nixie/commit/f77394a7888bba517f6302e9d2a57edcd71d2436))
* **skills:** apply a skill write at once under a rule that names it ([#1241](https://github.com/zgeoff/nixie/issues/1241)) ([23d881c](https://github.com/zgeoff/nixie/commit/23d881c674c2c151a2b3dfa1e986a116a64ec0b3))

## [0.84.1](https://github.com/zgeoff/nixie/compare/v0.84.0...v0.84.1) (2026-11-19)


### Bug Fixes

* **model-gateway:** count the usage of codex streams from a chatgpt plan ([#1256](https://github.com/zgeoff/nixie/issues/1256)) ([1b21a22](https://github.com/zgeoff/nixie/commit/1b21a22e20506fe7f77a5b1f09ea7feb79e2dca6))

## [0.84.0](https://github.com/zgeoff/nixie/compare/v0.83.2...v0.84.0) (2026-11-19)


### Features

* **rules:** let nixie list her mandates and rules with rules.list ([#1237](https://github.com/zgeoff/nixie/issues/1237)) ([9a93ee5](https://github.com/zgeoff/nixie/commit/9a93ee595d64bf7f505191263c2802345d280c7b))
* **web:** add a mandates item to the nav bar ([#1236](https://github.com/zgeoff/nixie/issues/1236)) ([1cfbaab](https://github.com/zgeoff/nixie/commit/1cfbaab751ab07e87a615a9329763591cf4127ec))

## [0.83.2](https://github.com/zgeoff/nixie/compare/v0.83.1...v0.83.2) (2026-11-19)


### Bug Fixes

* **codex:** opt into the experimental api for a plan login ([#1234](https://github.com/zgeoff/nixie/issues/1234)) ([776db51](https://github.com/zgeoff/nixie/commit/776db5164231d231847d08adcabfe7593c471992))

## [0.83.1](https://github.com/zgeoff/nixie/compare/v0.83.0...v0.83.1) (2026-11-18)


### Bug Fixes

* **backup:** fetch without a restic lock, and add the restore drill ([#1221](https://github.com/zgeoff/nixie/issues/1221)) ([83c8f92](https://github.com/zgeoff/nixie/commit/83c8f92e9f04b9eb24ad1f68a4f487020509a15f))

## [0.83.0](https://github.com/zgeoff/nixie/compare/v0.82.0...v0.83.0) (2026-11-18)


### Features

* **web:** add the files page for code-run files ([#1219](https://github.com/zgeoff/nixie/issues/1219)) ([7c6db4e](https://github.com/zgeoff/nixie/commit/7c6db4e74935baf4c99a39dad18b6ddb8f67f8e4))

## [0.82.0](https://github.com/zgeoff/nixie/compare/v0.81.0...v0.82.0) (2026-11-18)


### Features

* **connectors:** send a code-run file to the person ([#1214](https://github.com/zgeoff/nixie/issues/1214)) ([8c232f6](https://github.com/zgeoff/nixie/commit/8c232f6cb2c34c4f911f30ef4c401c4b61030197))
* **models:** run codex tasks on a chatgpt plan login ([#1216](https://github.com/zgeoff/nixie/issues/1216)) ([cc75800](https://github.com/zgeoff/nixie/commit/cc7580022c0783f07572283698b0bcc4b40d63e5))

## [0.81.0](https://github.com/zgeoff/nixie/compare/v0.80.1...v0.81.0) (2026-11-18)


### Features

* **backup:** add a stage-backup command that stages a set on request ([#1212](https://github.com/zgeoff/nixie/issues/1212)) ([ebc495b](https://github.com/zgeoff/nixie/commit/ebc495ba399e318a4dabd03ffb29524a0ee630fd))
* **search:** charge each search to its own paid-tool budgets ([#1213](https://github.com/zgeoff/nixie/issues/1213)) ([5e78c4c](https://github.com/zgeoff/nixie/commit/5e78c4c4786958b3468724f0934522d47f040226))


### Bug Fixes

* **web:** keep server-rendered controls shut until the page hydrates ([#1208](https://github.com/zgeoff/nixie/issues/1208)) ([2aaf3f1](https://github.com/zgeoff/nixie/commit/2aaf3f1d9da1200ba3c353e991eadef46f0210c7))

## [0.80.1](https://github.com/zgeoff/nixie/compare/v0.80.0...v0.80.1) (2026-11-18)


### Bug Fixes

* **model-gateway:** charge a cautious estimate for a reply with no usage ([#1211](https://github.com/zgeoff/nixie/issues/1211)) ([702a3d9](https://github.com/zgeoff/nixie/commit/702a3d982f57c0258385932bed8d89634fb31a7f))
* **sandbox-imp:** run the adapter's file commands without the broker requirement ([#1210](https://github.com/zgeoff/nixie/issues/1210)) ([c4e88b1](https://github.com/zgeoff/nixie/commit/c4e88b185c2402c7771bfff41ccba14357a44c8b))
* **sessions:** read a worker's answer past a trailing reasoning block ([#1206](https://github.com/zgeoff/nixie/issues/1206)) ([49e87ae](https://github.com/zgeoff/nixie/commit/49e87ae4ce3d35fc4ae8c235fe2a3ebd5ccc049c))

## [0.80.0](https://github.com/zgeoff/nixie/compare/v0.79.0...v0.80.0) (2026-11-17)


### Features

* **approvals:** show whether an approved call applied or failed ([#1193](https://github.com/zgeoff/nixie/issues/1193)) ([3aa0100](https://github.com/zgeoff/nixie/commit/3aa01004613fdec9fd4aeaa3f1359a4d6565b776))
* **budgets:** add budgets, paid tools and lifts ([#1204](https://github.com/zgeoff/nixie/issues/1204)) ([8af0ba7](https://github.com/zgeoff/nixie/commit/8af0ba76622b92e83058319a0211684cfa43c3ad))
* **mandates:** state the mandate limit and list active mandates ([#1195](https://github.com/zgeoff/nixie/issues/1195)) ([2c1b893](https://github.com/zgeoff/nixie/commit/2c1b8936597de6bd3d2d8e52a03f91f24924dc73))
* **memory:** read one clipped log entry whole ([#1196](https://github.com/zgeoff/nixie/issues/1196)) ([bdc68b4](https://github.com/zgeoff/nixie/commit/bdc68b4cfa043246aa2d0e8b9bf04104e2450cf2))
* **reminders:** replace conversation-target task definitions with reminders ([#1198](https://github.com/zgeoff/nixie/issues/1198)) ([bc2b199](https://github.com/zgeoff/nixie/commit/bc2b199ae587ed0acc1e4b7532366f6d87f3c63f))
* **sandbox:** bind each model grant to its own gateway route ([#1205](https://github.com/zgeoff/nixie/issues/1205)) ([7c7d728](https://github.com/zgeoff/nixie/commit/7c7d728bdc963e49dbd6723d354b789ff196c3b6))
* **tasks:** add a tasks.runs tool to read ended task runs ([#1194](https://github.com/zgeoff/nixie/issues/1194)) ([1542ebc](https://github.com/zgeoff/nixie/commit/1542ebc5b2aee0da75510c6c31157d428356b904))


### Bug Fixes

* **definitions:** store and export task.yaml as formatted yaml ([#1201](https://github.com/zgeoff/nixie/issues/1201)) ([a8c3b21](https://github.com/zgeoff/nixie/commit/a8c3b218f89e4921e2f5c1ccb88340ad441f3920))
* **sessions:** label a task's report with its name and id ([#1199](https://github.com/zgeoff/nixie/issues/1199)) ([d2bdf12](https://github.com/zgeoff/nixie/commit/d2bdf12ef2852386f976e1f116c976f306a19113))

## [0.79.0](https://github.com/zgeoff/nixie/compare/v0.78.0...v0.79.0) (2026-11-17)


### Features

* **memory:** let allow rules decide every memory write ([#1190](https://github.com/zgeoff/nixie/issues/1190)) ([04e2b81](https://github.com/zgeoff/nixie/commit/04e2b81dd19efc495e6fe427928ea5503fd04511))
* **spend:** add a hard stop for model spending ([#1188](https://github.com/zgeoff/nixie/issues/1188)) ([57a6feb](https://github.com/zgeoff/nixie/commit/57a6feb4d0cc13d70fecd8a13df223c6fe9cb772))
* **web:** move the proposals page to /proposals with a nav item ([#1184](https://github.com/zgeoff/nixie/issues/1184)) ([9122b7d](https://github.com/zgeoff/nixie/commit/9122b7dfd1eeedefea6a848e2e0e6ba24225fb9b))


### Bug Fixes

* **definitions:** raise the manifest format when a task change exports ([#1192](https://github.com/zgeoff/nixie/issues/1192)) ([0616f88](https://github.com/zgeoff/nixie/commit/0616f887d52af54016bdbd120b3e14c54fb0e579))
* **tasks:** page the task list and quiet a close the closer made ([#1187](https://github.com/zgeoff/nixie/issues/1187)) ([df020d7](https://github.com/zgeoff/nixie/commit/df020d7f9e87fb9b6efa260a9ea61d8b6fb9aecc))

## [0.78.0](https://github.com/zgeoff/nixie/compare/v0.77.0...v0.78.0) (2026-11-17)


### Features

* **actions:** run an approved in-turn call in the task's next step ([#1176](https://github.com/zgeoff/nixie/issues/1176)) ([2f56930](https://github.com/zgeoff/nixie/commit/2f569308c9b9e3eadb49e60c074bca419f54f407))
* **memory:** purge memory evidence when a record is forgotten ([#1178](https://github.com/zgeoff/nixie/issues/1178)) ([f413cfc](https://github.com/zgeoff/nixie/commit/f413cfcd2c4b80ad5ffb3fe06372a3c03de95c6b))
* **sessions:** let worker.run choose a selectable model ([#1185](https://github.com/zgeoff/nixie/issues/1185)) ([392314b](https://github.com/zgeoff/nixie/commit/392314bbcc2e51ad425b3208374cbca6973668b8))
* **spend:** route model requests through the spending gateway ([#1177](https://github.com/zgeoff/nixie/issues/1177)) ([d9578b1](https://github.com/zgeoff/nixie/commit/d9578b1cf57310ab0c705bdc41b611caf17d94ce))


### Bug Fixes

* **web:** load earlier history when the thread does not fill the view ([#1186](https://github.com/zgeoff/nixie/issues/1186)) ([7cea2eb](https://github.com/zgeoff/nixie/commit/7cea2eb652e33290faadb71c739f643a2656bdb4))

## [0.77.0](https://github.com/zgeoff/nixie/compare/v0.76.0...v0.77.0) (2026-11-16)


### ⚠ BREAKING CHANGES

* **memory:** remove the similarity push and memory.rate ([#1152](https://github.com/zgeoff/nixie/issues/1152))
* **policy:** rename the job destination permission to task ([#1140](https://github.com/zgeoff/nixie/issues/1140))
* **memory:** remove the sensitive flag and its columns ([#1130](https://github.com/zgeoff/nixie/issues/1130))

### Features

* **api:** serve the views of ended task runs, triggers and definitions ([#1160](https://github.com/zgeoff/nixie/issues/1160)) ([ff53ccd](https://github.com/zgeoff/nixie/commit/ff53ccd66d55d3b184110f073cdce5b82fe42fc9))
* **codex:** set the tool output limit and run the codex gates ([#1135](https://github.com/zgeoff/nixie/issues/1135)) ([684c604](https://github.com/zgeoff/nixie/commit/684c6046f3ec4b861d20165fab6387550ede671f))
* **codex:** set the tool-call wait in the tool server config ([#1142](https://github.com/zgeoff/nixie/issues/1142)) ([ec4111c](https://github.com/zgeoff/nixie/commit/ec4111c2dc1a80bfbeb5d43dc70685b18eda8a0f))
* **definitions:** add the runtime layer of task definitions ([#1156](https://github.com/zgeoff/nixie/issues/1156)) ([27486af](https://github.com/zgeoff/nixie/commit/27486afb1e6b6cd9a7bbbfd01685ea9153974f41))
* **definitions:** define and undo tasks from the conversation ([#1162](https://github.com/zgeoff/nixie/issues/1162)) ([8bf7250](https://github.com/zgeoff/nixie/commit/8bf7250c05868d5eafa38e9bd4825a49e0524e18))
* **definitions:** export task definitions to one pull request ([#1161](https://github.com/zgeoff/nixie/issues/1161)) ([30d12f6](https://github.com/zgeoff/nixie/commit/30d12f61c1e681021fb70e9a64feb03f6ad4fe11))
* **memory:** open sessions with a memory index and recall by topic ([#1143](https://github.com/zgeoff/nixie/issues/1143)) ([f3a7da0](https://github.com/zgeoff/nixie/commit/f3a7da0f54e709c7de4fed83da10bd8a6518bd0b))
* **memory:** place memory items by trigger phrase on each turn ([#1148](https://github.com/zgeoff/nixie/issues/1148)) ([d5f06dc](https://github.com/zgeoff/nixie/commit/d5f06dc0051555207646b19211df96e82d085d6a))
* **memory:** read a granted task's cited event on the log thread ([#1163](https://github.com/zgeoff/nixie/issues/1163)) ([02f478e](https://github.com/zgeoff/nixie/commit/02f478eff89d6fe89f33b26e79d2c79bb1ba706b))
* **memory:** read every item key through one lookup and purge evidence ([#1167](https://github.com/zgeoff/nixie/issues/1167)) ([e622140](https://github.com/zgeoff/nixie/commit/e622140a88bbbe9e2d0942fc2e84c95402572eb0))
* **model-gateway:** count a day and a month under host-only caps ([#1173](https://github.com/zgeoff/nixie/issues/1173)) ([476a2f3](https://github.com/zgeoff/nixie/commit/476a2f3a0a8693eb9d606751da527c840acdf028))
* **preview:** run a scheduled task every 5 minutes ([#1175](https://github.com/zgeoff/nixie/issues/1175)) ([8d1a405](https://github.com/zgeoff/nixie/commit/8d1a4054cd984e868bddb6f413c9e2c714167ea6))
* **sandbox-imp:** refuse closed egress on a host that cannot enforce it ([#1170](https://github.com/zgeoff/nixie/issues/1170)) ([56114b8](https://github.com/zgeoff/nixie/commit/56114b8a4d77878d2a8be80e75714fdef551ea2a))
* **tasks:** give a definition's task run its brief and the frame its report line ([#1149](https://github.com/zgeoff/nixie/issues/1149)) ([d0808e4](https://github.com/zgeoff/nixie/commit/d0808e4359624bf44152fe9290ef2480be60ddfe))
* **tasks:** give a task the conversation's log through a log grant ([#1159](https://github.com/zgeoff/nixie/issues/1159)) ([ae36138](https://github.com/zgeoff/nixie/commit/ae3613878db57bc26b8ada02da73313c7c986097))
* **tasks:** give each task definition a task that its fires run in ([#1139](https://github.com/zgeoff/nixie/issues/1139)) ([0d6351c](https://github.com/zgeoff/nixie/commit/0d6351c2de1845a4f099e04403b2db3c4d67ad90))
* **tasks:** give each task run of a definition a since block ([#1146](https://github.com/zgeoff/nixie/issues/1146)) ([e560675](https://github.com/zgeoff/nixie/commit/e560675d0acc8afb13cee0fb808be0ade43c7c88))
* **tasks:** show a fire's times in a trigger block and a reminder in the conversation ([#1147](https://github.com/zgeoff/nixie/issues/1147)) ([9a79598](https://github.com/zgeoff/nixie/commit/9a79598a80a7f3b94080dd469e9776c063b2240e))
* **tasks:** wake waiting tasks and list asleep tasks ([#1153](https://github.com/zgeoff/nixie/issues/1153)) ([8c06ec0](https://github.com/zgeoff/nixie/commit/8c06ec0c8e7d9c856b9a2d7fde5928691fdaef55))
* **tools:** add worker tool for one-question helper runs ([#1165](https://github.com/zgeoff/nixie/issues/1165)) ([cbf8e80](https://github.com/zgeoff/nixie/commit/cbf8e80a9b3c3730d4cd1f8b7c9348591b3d7229))
* **triggers:** add the schedule source ([#1150](https://github.com/zgeoff/nixie/issues/1150)) ([06d5b74](https://github.com/zgeoff/nixie/commit/06d5b746a02edbe4d594676b65861e8adfcbbdc4))
* **triggers:** add the trigger core ([#1145](https://github.com/zgeoff/nixie/issues/1145)) ([a462e6c](https://github.com/zgeoff/nixie/commit/a462e6cd8d03ed64c8e48f2d12ad2b527b65b50b))
* **web:** add ended-runs and definitions views and a worker line ([#1172](https://github.com/zgeoff/nixie/issues/1172)) ([e9b6e60](https://github.com/zgeoff/nixie/commit/e9b6e6080f0d492d964847f22f52d09e66bdcfd0))
* **web:** group the task dashboard by listed state with fires and filters ([#1164](https://github.com/zgeoff/nixie/issues/1164)) ([2450255](https://github.com/zgeoff/nixie/commit/2450255133ba8c1cd285b71a0ad7e4574bbe897f))


### Bug Fixes

* **tasks:** keep tasks.definitions for the conversation only ([#1174](https://github.com/zgeoff/nixie/issues/1174)) ([05b1284](https://github.com/zgeoff/nixie/commit/05b1284603b0ad13241d424dc674722a2a1c6b45))
* **web:** load each list before the passkey, mandate and task pages render ([#1137](https://github.com/zgeoff/nixie/issues/1137)) ([aa0eed7](https://github.com/zgeoff/nixie/commit/aa0eed70b22feea46f86ef331b7da9f7f9b20136))


### Code Refactoring

* **memory:** remove the sensitive flag and its columns ([#1130](https://github.com/zgeoff/nixie/issues/1130)) ([3066af0](https://github.com/zgeoff/nixie/commit/3066af0ac9fdbfef90c6b7c9b1b53009d9313040))
* **memory:** remove the similarity push and memory.rate ([#1152](https://github.com/zgeoff/nixie/issues/1152)) ([ec52c9a](https://github.com/zgeoff/nixie/commit/ec52c9afcbddcfcf8260983b8b64a4a977e05e35))
* **policy:** rename the job destination permission to task ([#1140](https://github.com/zgeoff/nixie/issues/1140)) ([d04eb3e](https://github.com/zgeoff/nixie/commit/d04eb3ed15df87b43776c363eec0334c919751b3))

## [0.76.0](https://github.com/zgeoff/nixie/compare/v0.75.0...v0.76.0) (2026-11-16)


### Features

* **definitions:** load task definitions in the seed ([#1129](https://github.com/zgeoff/nixie/issues/1129)) ([a0a7ed0](https://github.com/zgeoff/nixie/commit/a0a7ed00326244bb5658e365067b1b2494510af8))
* **tasks:** close finished disposable tasks and add task.close ([#1128](https://github.com/zgeoff/nixie/issues/1128)) ([411c098](https://github.com/zgeoff/nixie/commit/411c098238ee89416a0ccab7a526a361e4c87c62))


### Bug Fixes

* clamp negative sleeps and turn off onnx runtime telemetry ([#1134](https://github.com/zgeoff/nixie/issues/1134)) ([ff2e235](https://github.com/zgeoff/nixie/commit/ff2e235d9553252e6ef0ed938232562802d027e3))

## [0.75.0](https://github.com/zgeoff/nixie/compare/v0.74.0...v0.75.0) (2026-11-16)


### Features

* **actions:** run approved actions once under policy and reconcile unknown outcomes ([#1115](https://github.com/zgeoff/nixie/issues/1115)) ([4031011](https://github.com/zgeoff/nixie/commit/4031011d8ae75a0ca7e3af609e69ac2a83f1bdc5))
* **memory:** give memory items labels and a revision ([#1125](https://github.com/zgeoff/nixie/issues/1125)) ([6f8b005](https://github.com/zgeoff/nixie/commit/6f8b005f3b44674d25da173f317a4fb63effcbc3))
* **memory:** let nixie remove a record through the log.forget tool ([#1123](https://github.com/zgeoff/nixie/issues/1123)) ([2394fbe](https://github.com/zgeoff/nixie/commit/2394fbe6fba8bd52b9b29eded7bfa3857daa4b2b))
* **models:** run tasks on the codex harness ([#1127](https://github.com/zgeoff/nixie/issues/1127)) ([5d3cf18](https://github.com/zgeoff/nixie/commit/5d3cf18d543c39bd39058afd3e16fe9984c3a057))
* **policy:** propose rules from repeated approvals and add mandates ([#1110](https://github.com/zgeoff/nixie/issues/1110)) ([cacc0b1](https://github.com/zgeoff/nixie/commit/cacc0b10361a2b1afb25529683851e8fdac7d178))
* **tasks:** run each started task on a runner from a registry ([#1124](https://github.com/zgeoff/nixie/issues/1124)) ([e06e4c7](https://github.com/zgeoff/nixie/commit/e06e4c7fbb4bfb02a8bb7c65a0b9ce24a8747e4b))
* **web:** add an app shell with a nav bar and a mobile menu ([#1114](https://github.com/zgeoff/nixie/issues/1114)) ([172cabf](https://github.com/zgeoff/nixie/commit/172cabf3216407184cedd0d4e3e8d5bdec4be7c5))


### Bug Fixes

* **sandbox:** destroy sandboxes on images the release no longer holds ([#1118](https://github.com/zgeoff/nixie/issues/1118)) ([18259a8](https://github.com/zgeoff/nixie/commit/18259a812641ca5ddf59b93181c92aa124cdee2f))

## [0.74.0](https://github.com/zgeoff/nixie/compare/v0.73.0...v0.74.0) (2026-11-15)


### Features

* **verify:** add a read-only prod target ([#1111](https://github.com/zgeoff/nixie/issues/1111)) ([b432409](https://github.com/zgeoff/nixie/commit/b432409120e7e5ff3283aa0571f3509259edb728))

## [0.73.0](https://github.com/zgeoff/nixie/compare/v0.72.0...v0.73.0) (2026-11-15)


### ⚠ BREAKING CHANGES

* **memory:** delete the consolidator ([#1109](https://github.com/zgeoff/nixie/issues/1109))
* **memory:** delete the note-taker ([#1108](https://github.com/zgeoff/nixie/issues/1108))

### Features

* **approvals:** require a passkey to approve always-ask and lifting proposals ([#1107](https://github.com/zgeoff/nixie/issues/1107)) ([478e213](https://github.com/zgeoff/nixie/commit/478e2131399a51282627b472b7e60e52319bec8b))
* **connectors:** add the code.run tool in a throwaway sandbox ([#1104](https://github.com/zgeoff/nixie/issues/1104)) ([37a3960](https://github.com/zgeoff/nixie/commit/37a3960c40bd4757743862858ccee77fb03e9527))
* **conversation:** run the conversation guest from a bundle ([#1040](https://github.com/zgeoff/nixie/issues/1040)) ([7d29075](https://github.com/zgeoff/nixie/commit/7d29075675518cffcd45f5a43f29adb6ae5d1fad))


### Bug Fixes

* **deps:** update @tanstack/react-start to v1.169.5 ([#1106](https://github.com/zgeoff/nixie/issues/1106)) ([2daab20](https://github.com/zgeoff/nixie/commit/2daab2063f733832071e527c3e2afb255da32f63))
* **memory:** rewrite the memory tasks' records as the conversation's ([#1099](https://github.com/zgeoff/nixie/issues/1099)) ([2250dae](https://github.com/zgeoff/nixie/commit/2250dae44b0a15017e9fcd97ccfeaeec70134765))


### Code Refactoring

* **memory:** delete the consolidator ([#1109](https://github.com/zgeoff/nixie/issues/1109)) ([7584bfe](https://github.com/zgeoff/nixie/commit/7584bfe7afb2af294573e41d19e91d3f8f232ea9))
* **memory:** delete the note-taker ([#1108](https://github.com/zgeoff/nixie/issues/1108)) ([af12ee8](https://github.com/zgeoff/nixie/commit/af12ee8a16a4e3b276a7a971702b6be5e037ee2a))

## [0.72.0](https://github.com/zgeoff/nixie/compare/v0.71.0...v0.72.0) (2026-11-15)


### ⚠ BREAKING CHANGES

* **models:** run tasks on models outside claude through a request rewriter ([#1084](https://github.com/zgeoff/nixie/issues/1084))

### Features

* **api:** add pause controls and the recovery read ([#1101](https://github.com/zgeoff/nixie/issues/1101)) ([1353e21](https://github.com/zgeoff/nixie/commit/1353e2159c8e54f31023cb3da6f64a4e09f1e90d))
* **api:** let a forget take every record with its own text ([#1082](https://github.com/zgeoff/nixie/issues/1082)) ([b44fb72](https://github.com/zgeoff/nixie/commit/b44fb7270764cd7862ba444b503e7d61359ec6b3))
* **approvals:** show approval cards in the thread and a digest ([#1091](https://github.com/zgeoff/nixie/issues/1091)) ([fbab102](https://github.com/zgeoff/nixie/commit/fbab10225575ad68df087c879a18100ca08d5e6c))
* **connectors:** pause a web fetch host that answers with a rate limit ([#1088](https://github.com/zgeoff/nixie/issues/1088)) ([fc5362a](https://github.com/zgeoff/nixie/commit/fc5362adf6c938cd9346756dcb4b09ebe093712c))
* **connectors:** refuse a web fetch of a link that holds a secret ([#1095](https://github.com/zgeoff/nixie/issues/1095)) ([761cee3](https://github.com/zgeoff/nixie/commit/761cee361cc3018b2614f3ce30f1c66338e75ad4))
* **connectors:** return a stored web fetch page inside the cache time ([#1098](https://github.com/zgeoff/nixie/issues/1098)) ([41bd9f3](https://github.com/zgeoff/nixie/commit/41bd9f35eec71012a1ce7efc6c42054b3378ed2b))
* **db:** keep the newest 3 pre-migration copies and add an upgrade runbook ([#1092](https://github.com/zgeoff/nixie/issues/1092)) ([102da2c](https://github.com/zgeoff/nixie/commit/102da2cfc463c35897321d86971eed017892bf3f))
* **log:** end a restore with a holding marker ([#1090](https://github.com/zgeoff/nixie/issues/1090)) ([4c16156](https://github.com/zgeoff/nixie/commit/4c1615660d654f513595d1c809ec0d013e8c32c7))
* **memory:** let the user's rules decide memory writes ([#1085](https://github.com/zgeoff/nixie/issues/1085)) ([a0b8db4](https://github.com/zgeoff/nixie/commit/a0b8db4d53c38ec8f838257ff71f25e2ad097d05))
* **models:** run tasks on models outside claude through a request rewriter ([#1084](https://github.com/zgeoff/nixie/issues/1084)) ([c24e024](https://github.com/zgeoff/nixie/commit/c24e024e182bd2f79e4cc1e141b27be83f3105b5))
* **policy:** store rules in the new names definitions and task ([#1093](https://github.com/zgeoff/nixie/issues/1093)) ([1a7e1c2](https://github.com/zgeoff/nixie/commit/1a7e1c295b335dfb4f6f80d0fc4cc933475eb102))
* **sandbox:** log each memory kill of a guest program ([#1102](https://github.com/zgeoff/nixie/issues/1102)) ([e4c909a](https://github.com/zgeoff/nixie/commit/e4c909a4eaa96d278cf07f4d3062b39c2d474075))
* **sandbox:** take every sandbox's limits from one size table ([#1033](https://github.com/zgeoff/nixie/issues/1033)) ([1e53f83](https://github.com/zgeoff/nixie/commit/1e53f83427748cf9ea711cc9f0e68703c8444424))
* **secret-scan:** add the secret scan lib with the pinned public rules ([#1083](https://github.com/zgeoff/nixie/issues/1083)) ([9038f5d](https://github.com/zgeoff/nixie/commit/9038f5db1e77be006942140b12a8cd7b9f189cd5))
* **server:** check that the previous release starts on this build's data ([#1087](https://github.com/zgeoff/nixie/issues/1087)) ([363eef8](https://github.com/zgeoff/nixie/commit/363eef8b518b87ca30415d008b4f4eb1ee021c4c))
* **server:** start a restored nixie paused ([#1094](https://github.com/zgeoff/nixie/issues/1094)) ([a2b5871](https://github.com/zgeoff/nixie/commit/a2b5871e4016553a172049925de809fc8c545405))
* **tasks:** run each started task in task runs that end in one report ([#1100](https://github.com/zgeoff/nixie/issues/1100)) ([aed2082](https://github.com/zgeoff/nixie/commit/aed20829f87d2c4a93cd1ea01802d45083c2f5cc))
* **tasks:** tell the conversation about a restore ([#1097](https://github.com/zgeoff/nixie/issues/1097)) ([6f036aa](https://github.com/zgeoff/nixie/commit/6f036aa6620c4177ede4527840442d1d07482f0e))


### Bug Fixes

* **policy:** remove the retired read-only rule id from stored data ([#1081](https://github.com/zgeoff/nixie/issues/1081)) ([d15b85a](https://github.com/zgeoff/nixie/commit/d15b85a5c9273493367bba4e2ff5c682273c3cc0))
* **sessions:** read the status first in every session opening ([#1089](https://github.com/zgeoff/nixie/issues/1089)) ([f6ee083](https://github.com/zgeoff/nixie/commit/f6ee083ca8895d12afcb944c3101aa29cdfd52fa))

## [0.71.0](https://github.com/zgeoff/nixie/compare/v0.70.2...v0.71.0) (2026-11-14)


### Features

* **approvals:** answer every proposal through one approval record ([#1051](https://github.com/zgeoff/nixie/issues/1051)) ([087d692](https://github.com/zgeoff/nixie/commit/087d69206b6ee9040b6c0c5790634d13a19db868))
* **backup-job:** add the fetch and snapshots commands ([#1061](https://github.com/zgeoff/nixie/issues/1061)) ([fd10441](https://github.com/zgeoff/nixie/commit/fd104415b2374ece1d245384fface71c267ffaca))
* **backup-job:** number each publish in both backup repositories ([#1055](https://github.com/zgeoff/nixie/issues/1055)) ([ac6ccc2](https://github.com/zgeoff/nixie/commit/ac6ccc2f8bcea950425049550a0e395b332c63c1))
* **backup:** hold the backup schedule while a restore pause holds ([#1074](https://github.com/zgeoff/nixie/issues/1074)) ([ba32ae7](https://github.com/zgeoff/nixie/commit/ba32ae7e60cc68dae4c299e0fc6691e5e5b27483))
* **connectors:** ask before each fetch redirect ([#1044](https://github.com/zgeoff/nixie/issues/1044)) ([b6aa706](https://github.com/zgeoff/nixie/commit/b6aa706389eecaed5ee095db186cc11057ecbdda))
* **connectors:** rewrite noisy fetch URLs and retry the named page ([#1047](https://github.com/zgeoff/nixie/issues/1047)) ([f44d2db](https://github.com/zgeoff/nixie/commit/f44d2dbbbd2f04197c4c06d4da2bbb0f15c4c65e))
* **conversation:** set the tool-call wait in the agent sdk guest ([#1077](https://github.com/zgeoff/nixie/issues/1077)) ([4cce345](https://github.com/zgeoff/nixie/commit/4cce345316c5f5533ae9d863c7451d4a3f7e6cfc))
* **log:** restore the fetched backup pair and write the restore note ([#1068](https://github.com/zgeoff/nixie/issues/1068)) ([f9e5e78](https://github.com/zgeoff/nixie/commit/f9e5e78642aad2a65f117d5a18c5b79963e085d9))
* **memory:** mark a removed record in the moment and the thread ([#1043](https://github.com/zgeoff/nixie/issues/1043)) ([14a5762](https://github.com/zgeoff/nixie/commit/14a5762d08282ff89dbcaf3f1a83350e554964fb))
* **memory:** recall by subject and cap a recall page before its record ([#1045](https://github.com/zgeoff/nixie/issues/1045)) ([cafdbc0](https://github.com/zgeoff/nixie/commit/cafdbc0a11cd2de480bd4149aacf0e3e4113619e))
* **memory:** show the model each proposal by its derived short ID ([#1071](https://github.com/zgeoff/nixie/issues/1071)) ([418edb6](https://github.com/zgeoff/nixie/commit/418edb6ac684d37662acdbf715cf428d59248054))
* **memory:** show the photos in a kept moment to the model ([#1067](https://github.com/zgeoff/nixie/issues/1067)) ([278b41a](https://github.com/zgeoff/nixie/commit/278b41a011ef64073ae39bb1f5339cc87ee853c9))
* **memory:** store short ids in the moment and recall records ([#1060](https://github.com/zgeoff/nixie/issues/1060)) ([f941b82](https://github.com/zgeoff/nixie/commit/f941b82122984832571cc9fd852282f637dbd803))
* **model-gateway:** capture tagged model requests to a sealed spool ([#1046](https://github.com/zgeoff/nixie/issues/1046)) ([5cdfcc2](https://github.com/zgeoff/nixie/commit/5cdfcc2c7a731ea9d65b533c5a852583b121a8cc))
* **models:** declare each harness's tool-call wait in the turn frame ([#1059](https://github.com/zgeoff/nixie/issues/1059)) ([236aeba](https://github.com/zgeoff/nixie/commit/236aebaf4b8327384ced36f7aaa2c063ebb1a266))
* **models:** list each harness in the models config error ([#1075](https://github.com/zgeoff/nixie/issues/1075)) ([fad955c](https://github.com/zgeoff/nixie/commit/fad955c90176b52ef0f92abd5e8e28914b6a883b))
* **models:** put every harness behind one record and one frame encoder ([#1069](https://github.com/zgeoff/nixie/issues/1069)) ([cc877d4](https://github.com/zgeoff/nixie/commit/cc877d438dbcc70923a0ae5a25b945b62c8af2ed))
* **pause:** add the pause tables and refuse claims of paused work ([#1070](https://github.com/zgeoff/nixie/issues/1070)) ([ca7b31b](https://github.com/zgeoff/nixie/commit/ca7b31b7708a9b9970e904bec498727b33a74918))
* **policy:** decide every tool call through the full decision point ([#1041](https://github.com/zgeoff/nixie/issues/1041)) ([bb32752](https://github.com/zgeoff/nixie/commit/bb32752c6f42f498fb863730f4e4e3af88a810b6))
* **policy:** name task definitions in rules with definitions ([#1062](https://github.com/zgeoff/nixie/issues/1062)) ([d99dc40](https://github.com/zgeoff/nixie/commit/d99dc4000ed140d03db17853038b19d3cd4e4911))
* **sandbox:** drive image schemas and workflows from one tuple of image keys ([#1072](https://github.com/zgeoff/nixie/issues/1072)) ([8def0b1](https://github.com/zgeoff/nixie/commit/8def0b15a57b3bddef204919be7ab7517295f53b))
* **sandbox:** read each guest's count of memory kills ([#1076](https://github.com/zgeoff/nixie/issues/1076)) ([2c9b201](https://github.com/zgeoff/nixie/commit/2c9b201ee6ea1f91c355b9d48c1190f2a39d34e0))
* **tasks:** let a started task get the memory write tools ([#1035](https://github.com/zgeoff/nixie/issues/1035)) ([c0fb024](https://github.com/zgeoff/nixie/commit/c0fb0247566fa7bd142600dc62db640549835087))
* **tasks:** resume one task while nixie is paused ([#1073](https://github.com/zgeoff/nixie/issues/1073)) ([45eb275](https://github.com/zgeoff/nixie/commit/45eb275c7dcfd25ecef3b5103df38395d9a4e773))
* **tasks:** write a started task's brief as its first message ([#1049](https://github.com/zgeoff/nixie/issues/1049)) ([c18483d](https://github.com/zgeoff/nixie/commit/c18483d82b4094a163251e980321fffab2218dc2))
* **tools:** keep a search's cost out of what the model reads ([#1052](https://github.com/zgeoff/nixie/issues/1052)) ([1229fe9](https://github.com/zgeoff/nixie/commit/1229fe9480da684449aee57acee5b3a47fd25b2c))
* **tools:** record the cost of a search that a forget refuses ([#1057](https://github.com/zgeoff/nixie/issues/1057)) ([a7e9797](https://github.com/zgeoff/nixie/commit/a7e9797c6d769a55271bc14d3e1b201be7257f19))
* **turn-inputs:** log the exact input of each model request ([#1053](https://github.com/zgeoff/nixie/issues/1053)) ([1894021](https://github.com/zgeoff/nixie/commit/18940213e3bfd1508ba39b42ca9440b8b8894722))
* **verify:** add the verify cli with local and preview targets ([#1066](https://github.com/zgeoff/nixie/issues/1066)) ([f293655](https://github.com/zgeoff/nixie/commit/f2936553c1e97859dfe1806c3d0f2835effad911))
* **web:** preview what removing a record affects ([#1048](https://github.com/zgeoff/nixie/issues/1048)) ([a6bf0ba](https://github.com/zgeoff/nixie/commit/a6bf0baad727fbe33ffb8f276cd3bc49a99ce865))
* **wire:** carry the wait a rate-limited fetch reply asks for ([#1039](https://github.com/zgeoff/nixie/issues/1039)) ([2e57c17](https://github.com/zgeoff/nixie/commit/2e57c17dd148ba598ca730028175397296fd2163))


### Bug Fixes

* **deps:** update tanstack-query monorepo to v5.107.1 ([#1042](https://github.com/zgeoff/nixie/issues/1042)) ([885a598](https://github.com/zgeoff/nixie/commit/885a5987d20753f25cdbeb36078eb23a5073fe6e))
* **sessions:** clean the task session of a forgotten record ([#1032](https://github.com/zgeoff/nixie/issues/1032)) ([52f162c](https://github.com/zgeoff/nixie/commit/52f162c3de553c6a276699b24cc1e884a4125041))
* **sessions:** stop a task turn at its dollar limit when late spend lands ([#1050](https://github.com/zgeoff/nixie/issues/1050)) ([d7dea65](https://github.com/zgeoff/nixie/commit/d7dea6512c06e8850fbffaa7378dbf0977107c2d))

## [0.70.2](https://github.com/zgeoff/nixie/compare/v0.70.1...v0.70.2) (2026-11-13)


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.318 ([#983](https://github.com/zgeoff/nixie/issues/983)) ([48ecf61](https://github.com/zgeoff/nixie/commit/48ecf61218df12148b4137194bfaba70804275b9))
* **deps:** update @hono/node-server to fix advisories ([#1004](https://github.com/zgeoff/nixie/issues/1004)) ([441ef79](https://github.com/zgeoff/nixie/commit/441ef79d7626cad05d60788e2d4990829453530f))
* **deps:** update tanstack-query monorepo to v5.106.0 ([#996](https://github.com/zgeoff/nixie/issues/996)) ([43be9ca](https://github.com/zgeoff/nixie/commit/43be9ca1091db9837d0ac5e8adc3f74402f52f7b))
* **sandbox-imp:** accept impd major 7 with imp client 6 ([#1027](https://github.com/zgeoff/nixie/issues/1027)) ([877b57e](https://github.com/zgeoff/nixie/commit/877b57ec74586b97fc0b64feb4a41e06c616abd8))

## [0.70.1](https://github.com/zgeoff/nixie/compare/v0.70.0...v0.70.1) (2026-11-10)


### Bug Fixes

* **models:** bump the agent sdk to 0.3.322 for the 1m window of fable ([#985](https://github.com/zgeoff/nixie/issues/985)) ([814cd6c](https://github.com/zgeoff/nixie/commit/814cd6c75239f801875b953a1c30a462d4b9b6b4))

## [0.70.0](https://github.com/zgeoff/nixie/compare/v0.69.0...v0.70.0) (2026-11-09)


### ⚠ BREAKING CHANGES

* **counting-proxy:** count a route that speaks the responses api ([#902](https://github.com/zgeoff/nixie/issues/902))
* **sessions:** interrupt a task turn whose model calls reach its limit ([#900](https://github.com/zgeoff/nixie/issues/900))

### Features

* **connectors:** clean up search hits and give each a link id ([#981](https://github.com/zgeoff/nixie/issues/981)) ([d39d23a](https://github.com/zgeoff/nixie/commit/d39d23aa58ab787fe7891212a35c99c03aeb4e84))
* **counting-proxy:** count a route that speaks the responses api ([#902](https://github.com/zgeoff/nixie/issues/902)) ([11e7a45](https://github.com/zgeoff/nixie/commit/11e7a45bfa1cc8443dea3a30cad1fcc2f527b27e))
* **sessions:** interrupt a task turn whose model calls reach its limit ([#900](https://github.com/zgeoff/nixie/issues/900)) ([4273039](https://github.com/zgeoff/nixie/commit/42730396540c694e7dee2a8c066494c9418f406e))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.316 ([#893](https://github.com/zgeoff/nixie/issues/893)) ([df287a5](https://github.com/zgeoff/nixie/commit/df287a5e6fbe372509613de319328b1f7804adc9))
* **deps:** update patch updates ([#964](https://github.com/zgeoff/nixie/issues/964)) ([cae3d2a](https://github.com/zgeoff/nixie/commit/cae3d2a76531fff5f6e31113e656c38697e9a30a))
* **sessions:** carry on a task's interrupted turn after a resume ([#976](https://github.com/zgeoff/nixie/issues/976)) ([1603530](https://github.com/zgeoff/nixie/commit/160353040ed2af6eb2326f5fd72104c29a2132aa))
* **sessions:** count a failed task turn's spend toward its dollar limit ([#978](https://github.com/zgeoff/nixie/issues/978)) ([32f2ab0](https://github.com/zgeoff/nixie/commit/32f2ab073cef2a9bebb2a28bc372b6f01284fd6a))
* **sessions:** count a task turn's spend when its commit loses its lease ([#982](https://github.com/zgeoff/nixie/issues/982)) ([f14d799](https://github.com/zgeoff/nixie/commit/f14d79916e709ba0431220865e6ada5ae5acb9f7))

## [0.69.0](https://github.com/zgeoff/nixie/compare/v0.68.0...v0.69.0) (2026-11-08)


### Features

* **api:** report a forget's key backup state ([#937](https://github.com/zgeoff/nixie/issues/937)) ([c4206a1](https://github.com/zgeoff/nixie/commit/c4206a104a5652ec414a1e9805e2dc73a3089514))
* **backup:** read a forget's backup state from the sets that cover it ([#936](https://github.com/zgeoff/nixie/issues/936)) ([df791ea](https://github.com/zgeoff/nixie/commit/df791ea0dde67fbfe8f671adddcf3070da9a9b16))
* **backup:** report backup health in readiness, with notices ([#951](https://github.com/zgeoff/nixie/issues/951)) ([abafdc5](https://github.com/zgeoff/nixie/commit/abafdc56b8ef08cfac7a4a7687c8e98a8a1d6ab9))
* **connectors:** page through a long web page from its stored copy ([#934](https://github.com/zgeoff/nixie/issues/934)) ([ba0ee7a](https://github.com/zgeoff/nixie/commit/ba0ee7a38459313d4e24c80d4a374e1351904153))
* **connectors:** search the web through kagi under a daily call cap ([#935](https://github.com/zgeoff/nixie/issues/935)) ([06e4f18](https://github.com/zgeoff/nixie/commit/06e4f189559dacc8acb6c0dae18b372fb5481fd5))
* **definitions:** export runtime rule changes in one rolling pr ([#943](https://github.com/zgeoff/nixie/issues/943)) ([f4403c1](https://github.com/zgeoff/nixie/commit/f4403c13db305c89becb2c7a6076778640f53077))
* **definitions:** seed the rules with the widening check ([#939](https://github.com/zgeoff/nixie/issues/939)) ([488e766](https://github.com/zgeoff/nixie/commit/488e766e39c6fbc1270f6669b6329accb3982b0e))
* **fetch:** return a fetched image to the model as an image ([#947](https://github.com/zgeoff/nixie/issues/947)) ([0e5bee5](https://github.com/zgeoff/nixie/commit/0e5bee53c21bfb60d876c585dc72b42bafb25b5f))
* **memory:** search moments by meaning ([#918](https://github.com/zgeoff/nixie/issues/918)) ([0f540a5](https://github.com/zgeoff/nixie/commit/0f540a5ed845727d4c940f89f586c37cab5f8dde))
* **policy:** add the rule format, matching and the widening check ([#930](https://github.com/zgeoff/nixie/issues/930)) ([4ce5bba](https://github.com/zgeoff/nixie/commit/4ce5bba809abc8cbf1475905be8d5db2b823ae5c))
* **server:** answer rule changes from the host and the web client ([#941](https://github.com/zgeoff/nixie/issues/941)) ([410b9a1](https://github.com/zgeoff/nixie/commit/410b9a14cdc4acd8e3bc5ea09717806957f41a8f))


### Bug Fixes

* **backup:** pass recorded receipts on when a later pass step fails ([#952](https://github.com/zgeoff/nixie/issues/952)) ([693ddca](https://github.com/zgeoff/nixie/commit/693ddca62b9e3d1314de3e0722aabcfdbdfe92b9))
* **deps:** update @zgeoff/std to v0.4.3 ([#921](https://github.com/zgeoff/nixie/issues/921)) ([0edc45f](https://github.com/zgeoff/nixie/commit/0edc45f0979aed85adb02071c85e4f4e7375f9aa))
* **fetch:** keep a page's text whole past the link target budget ([#945](https://github.com/zgeoff/nixie/issues/945)) ([231d50e](https://github.com/zgeoff/nixie/commit/231d50ee3c0780e1fb4a24dbe45291c4455e333c))
* **fetch:** number a page's links in time linear in their count ([#942](https://github.com/zgeoff/nixie/issues/942)) ([358ad5c](https://github.com/zgeoff/nixie/commit/358ad5caf671214e2807f23f73a1cdd45cb308a4))
* **wire:** decode a frame in time linear in its size ([#940](https://github.com/zgeoff/nixie/issues/940)) ([ee4e727](https://github.com/zgeoff/nixie/commit/ee4e727732a4aa00b15b25c0cb887d694761b764))

## [0.68.0](https://github.com/zgeoff/nixie/compare/v0.67.0...v0.68.0) (2026-11-07)


### ⚠ BREAKING CHANGES

* **models:** refuse a role or task whose harness lacks what it needs ([#896](https://github.com/zgeoff/nixie/issues/896))
* **models:** a models.profiles entry needs harness: agent-sdk.

### Features

* **connectors:** show the start of an off-site link's path in its tag ([#913](https://github.com/zgeoff/nixie/issues/913)) ([1e539f7](https://github.com/zgeoff/nixie/commit/1e539f798967c008228d0bf0ee066f8497c34943))
* **fetch:** read plain http pages, trying https first ([#904](https://github.com/zgeoff/nixie/issues/904)) ([f73751a](https://github.com/zgeoff/nixie/commit/f73751a76c57a40aa471b371c858c77b5d23003d))
* **models:** name the harness that runs each model profile's turns ([#895](https://github.com/zgeoff/nixie/issues/895)) ([1531dea](https://github.com/zgeoff/nixie/commit/1531dea439dc65d756af34dfb3858ef36327aee1))
* **models:** refuse a role or task whose harness lacks what it needs ([#896](https://github.com/zgeoff/nixie/issues/896)) ([12ebe65](https://github.com/zgeoff/nixie/commit/12ebe656a1adba145a92c5a072d6e87e08f4d252))


### Bug Fixes

* **pulumi-k8s:** never retry a failed backup job run ([#909](https://github.com/zgeoff/nixie/issues/909)) ([5ced2c1](https://github.com/zgeoff/nixie/commit/5ced2c152354d1916ea85f81e4d3f7af8bf64ce5))
* **sessions:** keep a turn failure its retry recovers out of the note ([#914](https://github.com/zgeoff/nixie/issues/914)) ([4d783b6](https://github.com/zgeoff/nixie/commit/4d783b6b720cc7de856fef80d3dbb48eb01b4fca))

## [0.67.0](https://github.com/zgeoff/nixie/compare/v0.66.0...v0.67.0) (2026-11-06)


### Features

* **web:** show task messages as one-line links in the conversation ([#888](https://github.com/zgeoff/nixie/issues/888)) ([9318342](https://github.com/zgeoff/nixie/commit/9318342755113b900b85b564e36300ad3882c243))

## [0.66.0](https://github.com/zgeoff/nixie/compare/v0.65.0...v0.66.0) (2026-11-06)


### Features

* **research:** measure the memory each turn brings ([#864](https://github.com/zgeoff/nixie/issues/864)) ([55c7abc](https://github.com/zgeoff/nixie/commit/55c7abcbf14f226cf6101a91fa6f935409828156))


### Bug Fixes

* **async:** load glibc before musl in the file lock ([#873](https://github.com/zgeoff/nixie/issues/873)) ([f3e1090](https://github.com/zgeoff/nixie/commit/f3e10907c317e8486053f5b37d62865083309f2c))
* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.314 ([#886](https://github.com/zgeoff/nixie/issues/886)) ([fe8514b](https://github.com/zgeoff/nixie/commit/fe8514b74f25e7bf90dd3139db0985554acc33a6))
* **tasks:** take the SDK tool name in task.start, list true task state ([#881](https://github.com/zgeoff/nixie/issues/881)) ([83d21a3](https://github.com/zgeoff/nixie/commit/83d21a3127815bd95243de36385f2f1c45b7fab2))

## [0.65.0](https://github.com/zgeoff/nixie/compare/v0.64.0...v0.65.0) (2026-11-05)


### Features

* **api:** give a committed step's read cursor to clients ([#852](https://github.com/zgeoff/nixie/issues/852)) ([a5b5b0c](https://github.com/zgeoff/nixie/commit/a5b5b0c94ee64ed8c8ebf9e30ae7906be6e09afc))
* **sessions:** let a turn end with nothing sent ([#861](https://github.com/zgeoff/nixie/issues/861)) ([573f01e](https://github.com/zgeoff/nixie/commit/573f01e2ffcd86d2ba09521a78b4dfe8eefc912e))


### Bug Fixes

* **deps:** update @zgeoff/std to v0.4.2 ([#869](https://github.com/zgeoff/nixie/issues/869)) ([0778e3d](https://github.com/zgeoff/nixie/commit/0778e3d44de70bd697ea9bafc07cc9feb416933e))

## [0.64.0](https://github.com/zgeoff/nixie/compare/v0.63.0...v0.64.0) (2026-11-04)


### Features

* **api:** retry the conversation's failed turn ([#839](https://github.com/zgeoff/nixie/issues/839)) ([1742218](https://github.com/zgeoff/nixie/commit/1742218af2687f6a30c20e6d00f1ac1c2c766a79))
* **web:** name the cause of a failed turn and offer a retry ([#840](https://github.com/zgeoff/nixie/issues/840)) ([33cc9a5](https://github.com/zgeoff/nixie/commit/33cc9a5e6331ec1f9f36154c6044b042a1ce02e2))


### Bug Fixes

* **sessions:** fail a conversation turn on a refused model call ([#838](https://github.com/zgeoff/nixie/issues/838)) ([4dc1d86](https://github.com/zgeoff/nixie/commit/4dc1d8619ccf61eda49cc4245145cf452a40940b))

## [0.63.0](https://github.com/zgeoff/nixie/compare/v0.62.0...v0.63.0) (2026-11-04)


### Features

* **tasks:** start a task on its own model, persona and memory ([#829](https://github.com/zgeoff/nixie/issues/829)) ([e9f6fc5](https://github.com/zgeoff/nixie/commit/e9f6fc56b09407ca9395bd3fd20a8a0d7c145156))


### Bug Fixes

* **deps:** update @zgeoff/std to v0.4.1 ([#848](https://github.com/zgeoff/nixie/issues/848)) ([3f49e99](https://github.com/zgeoff/nixie/commit/3f49e998166f0cfdb27d49ae95cea221eb03dd1f))

## [0.62.0](https://github.com/zgeoff/nixie/compare/v0.61.0...v0.62.0) (2026-11-04)


### Features

* **models:** keep a model secret's name when impd holds the key ([#824](https://github.com/zgeoff/nixie/issues/824)) ([aba36ce](https://github.com/zgeoff/nixie/commit/aba36cebba7caf2acf59c414530c2ee0b131c5b9))


### Bug Fixes

* **deps:** update @anthropic-ai/claude-agent-sdk to v0.3.312 ([#809](https://github.com/zgeoff/nixie/issues/809)) ([fa81f48](https://github.com/zgeoff/nixie/commit/fa81f4835e40c988e40e760128f06a0fa9290dca))
* **deps:** update @zgeoff/std to v0.4.0 ([#845](https://github.com/zgeoff/nixie/issues/845)) ([c6ab41f](https://github.com/zgeoff/nixie/commit/c6ab41f7ae3b1a1528d6e8e1208f20e305738ae7))

## [0.61.0](https://github.com/zgeoff/nixie/compare/v0.60.0...v0.61.0) (2026-11-03)


### Features

* **tasks:** run started tasks on the nixie runner ([#816](https://github.com/zgeoff/nixie/issues/816)) ([e228224](https://github.com/zgeoff/nixie/commit/e2282244c25b85fa4463936449c6436eceb64e13))

## [0.60.0](https://github.com/zgeoff/nixie/compare/v0.59.1...v0.60.0) (2026-11-03)


### Features

* **backup:** stage snapshot sets and ship them with a backup job ([#716](https://github.com/zgeoff/nixie/issues/716)) ([3cddbbf](https://github.com/zgeoff/nixie/commit/3cddbbfaf93da716137b0a77783d2eeca0c9b1b9))


### Bug Fixes

* **deps:** update @zgeoff/std to v0.3.2 ([#801](https://github.com/zgeoff/nixie/issues/801)) ([d5e3693](https://github.com/zgeoff/nixie/commit/d5e3693c67ba6208f32a4d21cf67fbe51c425af3))
* **deps:** update onnxruntime-node to v1.31.1 ([#804](https://github.com/zgeoff/nixie/issues/804)) ([2b85360](https://github.com/zgeoff/nixie/commit/2b85360cf92e1b70b793806dd5cd113894721538))
* **deps:** update onnxruntime-web to v1.31.1 ([#805](https://github.com/zgeoff/nixie/issues/805)) ([e6c79e1](https://github.com/zgeoff/nixie/commit/e6c79e1092b7a37e081bb7c7e3a5138c76c45003))

## [0.59.1](https://github.com/zgeoff/nixie/compare/v0.59.0...v0.59.1) (2026-11-02)


### Bug Fixes

* **deps:** update patch updates ([#776](https://github.com/zgeoff/nixie/issues/776)) ([31dd394](https://github.com/zgeoff/nixie/commit/31dd394d491ea1067af870471537470a2083b312))
* **deps:** update sherpa-onnx-node to v2 ([#778](https://github.com/zgeoff/nixie/issues/778)) ([559b372](https://github.com/zgeoff/nixie/commit/559b372d1bef48a2d5e892fac2b279af887c7fe1))
* **deps:** update tanstack-query monorepo to v5.105.0 ([#789](https://github.com/zgeoff/nixie/issues/789)) ([534001a](https://github.com/zgeoff/nixie/commit/534001a78d53b33e9a3ab8e8eb392a819bbdc9bb))

## [0.59.0](https://github.com/zgeoff/nixie/compare/v0.58.1...v0.59.0) (2026-11-01)


### Features

* **research:** run programs in the code and worker images and size them ([#774](https://github.com/zgeoff/nixie/issues/774)) ([a71ebdf](https://github.com/zgeoff/nixie/commit/a71ebdfc5ecc967eb526b87385b9b9deed7762d9))


### Bug Fixes

* **deps:** update @zgeoff/std to v0.3.1 ([#768](https://github.com/zgeoff/nixie/issues/768)) ([9f9a187](https://github.com/zgeoff/nixie/commit/9f9a187a087f3d6faa87b799b6ba1b16d0454d94))

## [0.58.1](https://github.com/zgeoff/nixie/compare/v0.58.0...v0.58.1) (2026-10-31)


### Bug Fixes

* **deps:** update @modelcontextprotocol/client to v2.4.0 ([#751](https://github.com/zgeoff/nixie/issues/751)) ([ff2ad4e](https://github.com/zgeoff/nixie/commit/ff2ad4e1414076bb47e35db873b023c9599fd17b))
* **deps:** update @modelcontextprotocol/server to v2.4.0 ([#752](https://github.com/zgeoff/nixie/issues/752)) ([85e83fa](https://github.com/zgeoff/nixie/commit/85e83fac28258d8e9f937141987f2597ed4bd81b))
* **hooks:** exclude top-level paths from format-codemod too ([#762](https://github.com/zgeoff/nixie/issues/762)) ([fe2892c](https://github.com/zgeoff/nixie/commit/fe2892c0baff8c677bdbbf855477d19a84d66c74))

## [0.58.0](https://github.com/zgeoff/nixie/compare/v0.57.1...v0.58.0) (2026-10-30)


### Features

* **api:** give the task list its waits, controls and action counts ([#735](https://github.com/zgeoff/nixie/issues/735)) ([40d0fcc](https://github.com/zgeoff/nixie/commit/40d0fccd01dcbfb29fab6a6cb59a8069a14435a7))
* **web:** add the task dashboard and the task page controls ([#736](https://github.com/zgeoff/nixie/issues/736)) ([a9e0bbf](https://github.com/zgeoff/nixie/commit/a9e0bbfc0dc2b0887a42b85da67f3a543a8c9639))


### Bug Fixes

* **deps:** update tanstack-router monorepo ([#729](https://github.com/zgeoff/nixie/issues/729)) ([b356c51](https://github.com/zgeoff/nixie/commit/b356c51fc34739987725f4617a4280803bd3099c))

## [0.57.1](https://github.com/zgeoff/nixie/compare/v0.57.0...v0.57.1) (2026-10-29)


### Bug Fixes

* **api:** show a stop's cancelled action as cancelled in the thread ([#727](https://github.com/zgeoff/nixie/issues/727)) ([b45784a](https://github.com/zgeoff/nixie/commit/b45784a26737d84d685b83222ba0e8257db70989))

## [0.57.0](https://github.com/zgeoff/nixie/compare/v0.56.0...v0.57.0) (2026-10-29)


### Features

* **tasks:** pause, stop, restart, close and interrupt a task ([#724](https://github.com/zgeoff/nixie/issues/724)) ([79eb06b](https://github.com/zgeoff/nixie/commit/79eb06bb2b80e41df17f72ed5b262fe671fbb279))

## [0.56.0](https://github.com/zgeoff/nixie/compare/v0.55.0...v0.56.0) (2026-10-29)


### Features

* **memory:** let memory.edit move an item to another subject ([#723](https://github.com/zgeoff/nixie/issues/723)) ([7f8f9bc](https://github.com/zgeoff/nixie/commit/7f8f9bc261801184130f4dc168bfe170aacc26c4))

## [0.55.0](https://github.com/zgeoff/nixie/compare/v0.54.0...v0.55.0) (2026-10-29)


### Features

* **tasks:** start tasks from the conversation and route its messages ([#712](https://github.com/zgeoff/nixie/issues/712)) ([71b65b2](https://github.com/zgeoff/nixie/commit/71b65b277d42ad5af77eb9e75bd0a9b01f38426a))

## [0.54.0](https://github.com/zgeoff/nixie/compare/v0.53.0...v0.54.0) (2026-10-29)


### Features

* **contract:** publish the contract package to npm at each release ([#707](https://github.com/zgeoff/nixie/issues/707)) ([5adcfdc](https://github.com/zgeoff/nixie/commit/5adcfdc750a24a66cbfeadedccae9afa6855753e))

## [0.53.0](https://github.com/zgeoff/nixie/compare/v0.52.0...v0.53.0) (2026-10-29)


### Features

* **memory:** give recall a photo's image and let the model open it ([#706](https://github.com/zgeoff/nixie/issues/706)) ([7b90c9c](https://github.com/zgeoff/nixie/commit/7b90c9c8dcada12a7ddd935870ef0ad643e842d4))

## [0.52.0](https://github.com/zgeoff/nixie/compare/v0.51.0...v0.52.0) (2026-10-29)


### Features

* **memory:** mark an item sensitive so per-turn recall leaves it out ([#702](https://github.com/zgeoff/nixie/issues/702)) ([57b71c1](https://github.com/zgeoff/nixie/commit/57b71c1b352fc938098620774d03a5354367679d))

## [0.51.0](https://github.com/zgeoff/nixie/compare/v0.50.0...v0.51.0) (2026-10-28)


### Features

* **web:** browse, read, edit and destroy moments ([#698](https://github.com/zgeoff/nixie/issues/698)) ([862b982](https://github.com/zgeoff/nixie/commit/862b982d20a688b9baa7a77e00d2194a6b0d6f44))

## [0.50.0](https://github.com/zgeoff/nixie/compare/v0.49.2...v0.50.0) (2026-10-28)


### Features

* **memory:** read a moment as its conversation by default ([#697](https://github.com/zgeoff/nixie/issues/697)) ([0f8a9e8](https://github.com/zgeoff/nixie/commit/0f8a9e861819510e629b75987e3b99cd90730ce3))


### Bug Fixes

* run the skill-gate hook with bun --no-install ([#694](https://github.com/zgeoff/nixie/issues/694)) ([ff80b7b](https://github.com/zgeoff/nixie/commit/ff80b7b3d330e1936f9a0f33dad3425a32368501))

## [0.49.2](https://github.com/zgeoff/nixie/compare/v0.49.1...v0.49.2) (2026-10-28)


### Bug Fixes

* **deps:** update orpc monorepo to v1.16.0 ([#691](https://github.com/zgeoff/nixie/issues/691)) ([bcd70a8](https://github.com/zgeoff/nixie/commit/bcd70a8aa72735fcd0d6ae5bd767652c773bbe9f))
* **deps:** update patch updates ([#664](https://github.com/zgeoff/nixie/issues/664)) ([edecc7e](https://github.com/zgeoff/nixie/commit/edecc7e89116a2b05543e11281ca21d1d7035340))

## [0.49.1](https://github.com/zgeoff/nixie/compare/v0.49.0...v0.49.1) (2026-10-28)


### Bug Fixes

* **deps:** update qs to fix advisories ([#685](https://github.com/zgeoff/nixie/issues/685)) ([cf8aa5b](https://github.com/zgeoff/nixie/commit/cf8aa5b8bf1c85e188a499b20fc11ae84df80c77))


### Performance Improvements

* **server:** make the in-process start cheaper for tests ([#682](https://github.com/zgeoff/nixie/issues/682)) ([0428074](https://github.com/zgeoff/nixie/commit/0428074a9bbceb8df4806554621cef4db3cf25ff))

## [0.49.0](https://github.com/zgeoff/nixie/compare/v0.48.0...v0.49.0) (2026-10-26)


### Features

* **memory:** add the moment records, projections and store writes ([#673](https://github.com/zgeoff/nixie/issues/673)) ([518b81e](https://github.com/zgeoff/nixie/commit/518b81e07b4c1d3e4e57f38d548b849f021b6c24))
* **memory:** destroy a moment by shredding its own records' keys ([#675](https://github.com/zgeoff/nixie/issues/675)) ([625ad9c](https://github.com/zgeoff/nixie/commit/625ad9cbecd03821d3f9d85901c2326163bd615f))
* **memory:** give the conversation the six moment tools ([#674](https://github.com/zgeoff/nixie/issues/674)) ([1085687](https://github.com/zgeoff/nixie/commit/1085687392455613cf2750e3c00751b6e339ad04))
* **memory:** show moments in the status, the events and the export ([#676](https://github.com/zgeoff/nixie/issues/676)) ([fe1a46f](https://github.com/zgeoff/nixie/commit/fe1a46f93874cc848e8ce1467855aecf08cb3fbc))


### Bug Fixes

* **contract:** label a voice composition of several words unknown ([#679](https://github.com/zgeoff/nixie/issues/679)) ([11547da](https://github.com/zgeoff/nixie/commit/11547dadd71ed78b45a7a310b512d6c09cc7d845))

## [0.48.0](https://github.com/zgeoff/nixie/compare/v0.47.0...v0.48.0) (2026-10-26)


### Features

* **research:** measure the consent checker on real messages ([#669](https://github.com/zgeoff/nixie/issues/669)) ([8f70a9b](https://github.com/zgeoff/nixie/commit/8f70a9be49a7018099c563aa8c0cb75ec774034d))


### Bug Fixes

* **tasks:** open no wait for a question to a task on its own schedule ([#662](https://github.com/zgeoff/nixie/issues/662)) ([ae887e2](https://github.com/zgeoff/nixie/commit/ae887e27a38aa0690032ad74ea6dd3e17851cb22))

## [0.47.0](https://github.com/zgeoff/nixie/compare/v0.46.0...v0.47.0) (2026-10-25)


### Features

* **research:** choose what speaks a voice reply ([#650](https://github.com/zgeoff/nixie/issues/650)) ([ab4b32f](https://github.com/zgeoff/nixie/commit/ab4b32f41badc17d3fc1b45ee884aec133a43eb0))
* **tasks:** let tasks and the conversation message each other ([#654](https://github.com/zgeoff/nixie/issues/654)) ([68eef7c](https://github.com/zgeoff/nixie/commit/68eef7c8fd3ecd5b9f073f15300df1dad6a22f0b))


### Bug Fixes

* **deps:** update tanstack-router monorepo ([#607](https://github.com/zgeoff/nixie/issues/607)) ([b828e6d](https://github.com/zgeoff/nixie/commit/b828e6d3192931772be916bcd18c4ef883f194d2))
* **memory:** tell the model a self-note retires with no quote ([#653](https://github.com/zgeoff/nixie/issues/653)) ([fbc6efc](https://github.com/zgeoff/nixie/commit/fbc6efc2448dbdf7e27ccd8fae9cfc59e0b37acf))
* **sandbox-imp:** accept impd 5 beside impd 2, 3 and 4 ([#657](https://github.com/zgeoff/nixie/issues/657)) ([e58bc29](https://github.com/zgeoff/nixie/commit/e58bc29e61f48355d4f3614ee248fe0246b32506))

## [0.46.0](https://github.com/zgeoff/nixie/compare/v0.45.0...v0.46.0) (2026-10-24)


### Features

* **definitions:** export an approved prompt override as a pull request ([#632](https://github.com/zgeoff/nixie/issues/632)) ([b799dbf](https://github.com/zgeoff/nixie/commit/b799dbfe151cf1a160759fdce789d829374eef52))
* **prompts:** let the owner answer the model's prompt proposals ([#633](https://github.com/zgeoff/nixie/issues/633)) ([f1ac59d](https://github.com/zgeoff/nixie/commit/f1ac59dac146a99153846036a814ca84c7ae1740))
* **prompts:** record prompt proposals and their answers ([#624](https://github.com/zgeoff/nixie/issues/624)) ([c9de885](https://github.com/zgeoff/nixie/commit/c9de8853f031de1fffab1b214d25286b274bbade))

## [0.45.0](https://github.com/zgeoff/nixie/compare/v0.44.0...v0.45.0) (2026-10-24)


### Features

* **memory:** forget every memory item through reset --only memories ([#619](https://github.com/zgeoff/nixie/issues/619)) ([5cc8312](https://github.com/zgeoff/nixie/commit/5cc83129d0c4f0ec4d28449eb323ebdf9f8c03e1))
* **prompts:** add prompt_read and a check for a prompt proposal ([#623](https://github.com/zgeoff/nixie/issues/623)) ([294b555](https://github.com/zgeoff/nixie/commit/294b5556f524ab92a80fb946cabd57652a6c6f66))
* **research:** measure how a voice turn ends on real speech ([#640](https://github.com/zgeoff/nixie/issues/640)) ([85d7ce4](https://github.com/zgeoff/nixie/commit/85d7ce4d10da990779c72b13c1cecad07351a138))
* **server:** shred the conversation through reset --only conversations ([#620](https://github.com/zgeoff/nixie/issues/620)) ([4cd58b6](https://github.com/zgeoff/nixie/commit/4cd58b6a93827d53c779fd00a8851c87ab1f8da1))
* **web:** show no placeholder for a message whose text is shredded ([#621](https://github.com/zgeoff/nixie/issues/621)) ([9a4682f](https://github.com/zgeoff/nixie/commit/9a4682f888d7810fb40e783e2310f0dc71e99676))


### Bug Fixes

* **research:** keep a pause when its transcript fails ([#646](https://github.com/zgeoff/nixie/issues/646)) ([59f90d4](https://github.com/zgeoff/nixie/commit/59f90d4fe6ffbfe742cc50967efa6c974a880d27))

## [0.44.0](https://github.com/zgeoff/nixie/compare/v0.43.0...v0.44.0) (2026-10-24)


### Features

* **web:** ask for the microphone once so keyboard voice typing works ([#636](https://github.com/zgeoff/nixie/issues/636)) ([6e0093d](https://github.com/zgeoff/nixie/commit/6e0093d4bb59222f7f1f1417ed8672d9da5ef2a6))

## [0.43.0](https://github.com/zgeoff/nixie/compare/v0.42.0...v0.43.0) (2026-10-24)


### ⚠ BREAKING CHANGES

* this release reads definitions formats 2 and 3, and refuses format 1.

### Features

* override built-in prompts from a prompts map in nixie.yaml ([#595](https://github.com/zgeoff/nixie/issues/595)) ([b638e4f](https://github.com/zgeoff/nixie/commit/b638e4fc302ef6db6eb09fb7a302ff87bf9fa35a))
* **research:** measure retrieval on a deployment's own turns ([#634](https://github.com/zgeoff/nixie/issues/634)) ([ad0209b](https://github.com/zgeoff/nixie/commit/ad0209b9925580f65a28360b637fbabff6a69702))


### Bug Fixes

* **ci:** pass the shell, workflows and test timeouts checks ([#616](https://github.com/zgeoff/nixie/issues/616)) ([f404057](https://github.com/zgeoff/nixie/commit/f4040577c21b8ff409b956915bbf311cf54c3465))
* **memory:** list memory items newest first, one page per list ([#637](https://github.com/zgeoff/nixie/issues/637)) ([6383697](https://github.com/zgeoff/nixie/commit/6383697adcc875fe7ab9ed701edbde3e9818263c))
* **sandbox-imp:** accept impd 4 beside impd 2 and 3 ([#609](https://github.com/zgeoff/nixie/issues/609)) ([a76a2c9](https://github.com/zgeoff/nixie/commit/a76a2c9b86186030a308dc39c2fe88b2885d4321))

## [0.42.0](https://github.com/zgeoff/nixie/compare/v0.41.0...v0.42.0) (2026-10-24)


### ⚠ BREAKING CHANGES

* nixie grants model secrets under new names. A deployment stores each secret under its nixie-model- name and adds those names to the token's grantable list before it runs this release. Sandboxes created on the old names keep working until they are replaced.

### Features

* add backup and restore commands, and prefix model secrets ([#589](https://github.com/zgeoff/nixie/issues/589)) ([64915fc](https://github.com/zgeoff/nixie/commit/64915fc8ee641681233b69993335456bc60ecc4f))
* **deploy:** add a pulumi component for nixie's pod on kubernetes ([#577](https://github.com/zgeoff/nixie/issues/577)) ([1730535](https://github.com/zgeoff/nixie/commit/17305356814c77112f564223dfa6508063b488da))
* **deploy:** add the web client and the backup to the k8s component ([#578](https://github.com/zgeoff/nixie/issues/578)) ([438d29c](https://github.com/zgeoff/nixie/commit/438d29c2ea9b65b32e0b8c8f5bdd3a46ea34f2a7))
* **memory:** let the model and the writer set an end time on a memory ([#573](https://github.com/zgeoff/nixie/issues/573)) ([ee03aa9](https://github.com/zgeoff/nixie/commit/ee03aa9f2e48d314704a6b296f155104680ec12d))
* **memory:** tell the conversation when a memory item lapses ([#585](https://github.com/zgeoff/nixie/issues/585)) ([23aed26](https://github.com/zgeoff/nixie/commit/23aed261ca307c7b8b9a9d84abc065ecf3bd27ea))
* **preview:** hold the preview model's list prices in its profile ([#590](https://github.com/zgeoff/nixie/issues/590)) ([c2f9751](https://github.com/zgeoff/nixie/commit/c2f9751107984da2e9272230b8927dc2ec6a1e76))
* **skills:** vendor a published skill by definitions pull request ([#572](https://github.com/zgeoff/nixie/issues/572)) ([2626bc3](https://github.com/zgeoff/nixie/commit/2626bc3eefb17aa3258a61ec7cda28ca27d4a64a))


### Bug Fixes

* **counting-proxy:** price a long prompt at its long-prompt rates ([#588](https://github.com/zgeoff/nixie/issues/588)) ([0717fb8](https://github.com/zgeoff/nixie/commit/0717fb83bfdbcb11561ea8e2bcf1461039cb0328))
* **sandbox-imp:** accept impd 3 while nixie uses imp client 2 ([#598](https://github.com/zgeoff/nixie/issues/598)) ([fd2bd56](https://github.com/zgeoff/nixie/commit/fd2bd56d8bac0c654ed1546d206dd65096ac04ed))

## [0.41.0](https://github.com/zgeoff/nixie/compare/v0.40.0...v0.41.0) (2026-10-22)


### ⚠ BREAKING CHANGES

* **connectors:** run each web fetch in a sandbox of its own ([#530](https://github.com/zgeoff/nixie/issues/530))

### Features

* **connectors:** run each web fetch in a sandbox of its own ([#530](https://github.com/zgeoff/nixie/issues/530)) ([924b969](https://github.com/zgeoff/nixie/commit/924b969be1e8b4faf827783758e1cbba1378ac6e))
* **counting-proxy:** count model spend and refuse past a limit ([#566](https://github.com/zgeoff/nixie/issues/566)) ([8a1018c](https://github.com/zgeoff/nixie/commit/8a1018c509ff62c3d2a55e28a5e70afe15a6ae70))
* **db:** admit the pin operation in memory proposals ([#559](https://github.com/zgeoff/nixie/issues/559)) ([9dc1bc3](https://github.com/zgeoff/nixie/commit/9dc1bc314a37a43803a3770a5e99bb79237a7722))
* **definitions:** record the git-sync commit and repo in each seed ([#563](https://github.com/zgeoff/nixie/issues/563)) ([43cc476](https://github.com/zgeoff/nixie/commit/43cc476d495d44cce959369f327f423a46f4c957))
* **definitions:** template the skill export's title and message ([#554](https://github.com/zgeoff/nixie/issues/554)) ([6138075](https://github.com/zgeoff/nixie/commit/6138075eb9583ef4187f0db75b82144513aefeef))
* **memory:** add a pin proposal for an item the model asks to pin ([#562](https://github.com/zgeoff/nixie/issues/562)) ([e7dc2c4](https://github.com/zgeoff/nixie/commit/e7dc2c4e9f8c9b2e496e9cd3d40184222495f05e))
* **memory:** add memory.pin and memory.unpin for the model ([#564](https://github.com/zgeoff/nixie/issues/564)) ([583ac83](https://github.com/zgeoff/nixie/commit/583ac83d772cfd2091c70e77525bc514b5d08bac))
* **memory:** delete selected retired memory items in one checked action ([#558](https://github.com/zgeoff/nixie/issues/558)) ([5ca6adb](https://github.com/zgeoff/nixie/commit/5ca6adb3d212a175eb2c3bf7a7e37832a5e460b0))
* **memory:** let a deployment turn off the writer and the consolidator ([#569](https://github.com/zgeoff/nixie/issues/569)) ([d197999](https://github.com/zgeoff/nixie/commit/d1979994dd2f342a067927aa18121a3a72fb9b8d))
* **memory:** let a memory item with an end time lapse on its own ([#553](https://github.com/zgeoff/nixie/issues/553)) ([2f16522](https://github.com/zgeoff/nixie/commit/2f165225f72dc0fe4add1fcb89b9c299df3035ed))
* **memory:** show memory notices with undo, keep and retire ([#552](https://github.com/zgeoff/nixie/issues/552)) ([7970062](https://github.com/zgeoff/nixie/commit/797006287486c0bb090e35ae621271f768e5c3d6))
* **memory:** show the pinned count and tokens to the model ([#567](https://github.com/zgeoff/nixie/issues/567)) ([6a49f94](https://github.com/zgeoff/nixie/commit/6a49f94eb98dffd996c6004d0bafdbf65efac7ec))
* **server:** name the refused image in imp host readiness ([#556](https://github.com/zgeoff/nixie/issues/556)) ([3e541ba](https://github.com/zgeoff/nixie/commit/3e541badd7d58de10f7a042417f420c2fe74d88a))
* **web:** label each web fetch with the page it ended at ([#570](https://github.com/zgeoff/nixie/issues/570)) ([6d36f25](https://github.com/zgeoff/nixie/commit/6d36f252caa98a10a55d22630e306d4d558b1c5f))


### Bug Fixes

* **compose:** re-pin caddy to the rebuilt 2.11.7-alpine digest ([#546](https://github.com/zgeoff/nixie/issues/546)) ([c447b64](https://github.com/zgeoff/nixie/commit/c447b6412b19ae78b3a6d89d1a138164d2d9209f))
* **deps:** update @tanstack/react-start to v1.169.2 ([#538](https://github.com/zgeoff/nixie/issues/538)) ([2053513](https://github.com/zgeoff/nixie/commit/20535135722053ce7b7a1a7205dbb34aee3700bf))
* **testing:** treat a dead process state as gone in the process probe ([#542](https://github.com/zgeoff/nixie/issues/542)) ([8104fe0](https://github.com/zgeoff/nixie/commit/8104fe07231905fd218cb64688f8e88f5acbb6f0))

## [0.40.0](https://github.com/zgeoff/nixie/compare/v0.39.2...v0.40.0) (2026-10-21)


### Features

* **connectors:** read web fetch links as short ids kept per session ([#524](https://github.com/zgeoff/nixie/issues/524)) ([52161df](https://github.com/zgeoff/nixie/commit/52161df0defb2a51c03b6e9377e543a6694fdd89))

## [0.39.2](https://github.com/zgeoff/nixie/compare/v0.39.1...v0.39.2) (2026-10-21)


### Bug Fixes

* **definitions:** record an adopted skill and close its exports ([#504](https://github.com/zgeoff/nixie/issues/504)) ([3823934](https://github.com/zgeoff/nixie/commit/382393455ff9df02b7a9ce1531142f7e4d8f2459))
* scope the pre-push checks to the pushed commits ([#516](https://github.com/zgeoff/nixie/issues/516)) ([3948cb6](https://github.com/zgeoff/nixie/commit/3948cb6ce2133e0b287f7e7b8574eb5caaa679d0))

## [0.39.1](https://github.com/zgeoff/nixie/compare/v0.39.0...v0.39.1) (2026-10-21)


### Bug Fixes

* **definitions:** warn in a skill export pull request under format 1 ([#500](https://github.com/zgeoff/nixie/issues/500)) ([932d21d](https://github.com/zgeoff/nixie/commit/932d21df46bed3b065fdf1b22a58c1833664a366))
* keep a long web page inline as truncated text ([#503](https://github.com/zgeoff/nixie/issues/503)) ([cc94867](https://github.com/zgeoff/nixie/commit/cc94867bdab46c19d59efefc5d74bc342de3834f))

## [0.39.0](https://github.com/zgeoff/nixie/compare/v0.38.0...v0.39.0) (2026-10-21)


### Features

* **geo-1510:** export skills nixie writes as definitions pull requests ([#484](https://github.com/zgeoff/nixie/issues/484)) ([cec4833](https://github.com/zgeoff/nixie/commit/cec48333561a054672267224a0542f277738ea6f))
* **geo-1510:** lay skills nixie writes over the definitions ([#476](https://github.com/zgeoff/nixie/issues/476)) ([3cdbd6d](https://github.com/zgeoff/nixie/commit/3cdbd6d9aad0ebea2feb6a1406cf4a107966cfa1))
* **geo-1510:** open skill export pull requests through the github api ([#485](https://github.com/zgeoff/nixie/issues/485)) ([0c33d97](https://github.com/zgeoff/nixie/commit/0c33d977525f8cced10b39eaa0638bdeee555c61))
* **geo-1510:** put an approved skill in force at once ([#477](https://github.com/zgeoff/nixie/issues/477)) ([5020b18](https://github.com/zgeoff/nixie/commit/5020b18bcf0daadd67d0aa15096f919e1636c4ab))
* **geo-1510:** show and resolve written-skill conflicts ([#478](https://github.com/zgeoff/nixie/issues/478)) ([b4390ad](https://github.com/zgeoff/nixie/commit/b4390ad9fef5c74932d32466fce3acd51bdacf18))

## [0.38.0](https://github.com/zgeoff/nixie/compare/v0.37.0...v0.38.0) (2026-10-21)


### Features

* **geo-1168:** remove the image offer tools ([#472](https://github.com/zgeoff/nixie/issues/472)) ([6547bb2](https://github.com/zgeoff/nixie/commit/6547bb2f493613446d9fc8c9e0c8d2d0af0f2287))
* **geo-1168:** save a memory from a photo as a proposal ([#470](https://github.com/zgeoff/nixie/issues/470)) ([8b73603](https://github.com/zgeoff/nixie/commit/8b736037eb9b9901dc8608e670de37e5f781cdfd))
* **geo-1168:** show the photo beside a photo proposal ([#471](https://github.com/zgeoff/nixie/issues/471)) ([112c58b](https://github.com/zgeoff/nixie/commit/112c58bbcffd8eee5ce44fe8dd223767af393dfd))
* **geo-1446:** keep link targets in fetched page text ([#492](https://github.com/zgeoff/nixie/issues/492)) ([b09d79c](https://github.com/zgeoff/nixie/commit/b09d79cebad17559c70eb65f56e523975426115c))
* **geo-1511:** review skill proposals through host commands ([#464](https://github.com/zgeoff/nixie/issues/464)) ([a8c79f3](https://github.com/zgeoff/nixie/commit/a8c79f3a85ec1880bfa05ad4d58795ed4e68d8d8))
* **geo-1512:** list pending skill proposals with skill_pending ([#469](https://github.com/zgeoff/nixie/issues/469)) ([bc611ee](https://github.com/zgeoff/nixie/commit/bc611eecc8b2970213020d74aa527bd040ccfa86))


### Bug Fixes

* **deps:** update @tanstack/react-start to v1.169.1 ([#457](https://github.com/zgeoff/nixie/issues/457)) ([37041a9](https://github.com/zgeoff/nixie/commit/37041a9225e93c630eb81c181f47354d34d391bc))
* **deps:** update patch updates ([#418](https://github.com/zgeoff/nixie/issues/418)) ([ac9ef60](https://github.com/zgeoff/nixie/commit/ac9ef6000e95ed7cfa5ec254b3fe047c6461bc58))
* **deps:** update playwright-core to v1.64.0 ([#377](https://github.com/zgeoff/nixie/issues/377)) ([7d1ffbf](https://github.com/zgeoff/nixie/commit/7d1ffbf55991d5b2744589e2df50a1c62c713774))
* **geo-1495:** give nixie its own broker placeholder ([#468](https://github.com/zgeoff/nixie/issues/468)) ([6493aaa](https://github.com/zgeoff/nixie/commit/6493aaa0f7ea42aebd4f7505271c28a33058e707))
* **geo-1513:** run browser suites serially after the parallel run ([#458](https://github.com/zgeoff/nixie/issues/458)) ([75b4e01](https://github.com/zgeoff/nixie/commit/75b4e010b487a44b48f0a6cbd77fcc3b1c76b3fd))
* **geo-1517:** take the log page scan limit from the query ([#467](https://github.com/zgeoff/nixie/issues/467)) ([a2eae33](https://github.com/zgeoff/nixie/commit/a2eae334654bd27060321e219b3e60c46b96ab96))

## [0.37.0](https://github.com/zgeoff/nixie/compare/v0.36.0...v0.37.0) (2026-10-19)


### Features

* **geo-1319:** count memory subjects and dry-run the subjects migration ([#389](https://github.com/zgeoff/nixie/issues/389)) ([bc0c6cd](https://github.com/zgeoff/nixie/commit/bc0c6cd845c952aa7e924950392cec86720056bd))
* **geo-1319:** give each memory item a subject: owner, self or shared ([#387](https://github.com/zgeoff/nixie/issues/387)) ([376026e](https://github.com/zgeoff/nixie/commit/376026e1fcd8fb031e303c3beff95578a9739a6d))
* **geo-1319:** give the note-taker subjects and a self-note flag ([#397](https://github.com/zgeoff/nixie/issues/397)) ([61f94c7](https://github.com/zgeoff/nixie/commit/61f94c7dda44c8add6f6f97ed9e3c50df521da0c))


### Bug Fixes

* **geo-1478:** index only the words you typed in each past message ([#452](https://github.com/zgeoff/nixie/issues/452)) ([93753da](https://github.com/zgeoff/nixie/commit/93753da88e47d4838d2dc910072a896b13850cb4))

## [0.36.0](https://github.com/zgeoff/nixie/compare/v0.35.1...v0.36.0) (2026-10-19)


### Features

* **geo-1476:** publish the definitions manifest schema in each release ([#440](https://github.com/zgeoff/nixie/issues/440)) ([1da50a0](https://github.com/zgeoff/nixie/commit/1da50a0462511dab0c37e785173dd64aee54a988))
* **geo-391:** add skill_read and the skill reload tools ([#414](https://github.com/zgeoff/nixie/issues/414)) ([fdf2566](https://github.com/zgeoff/nixie/commit/fdf2566069d06e4b22840a9c56c8e37bc09f178b))
* **geo-391:** check and seed skills from definitions format 2 ([#411](https://github.com/zgeoff/nixie/issues/411)) ([5dd05ee](https://github.com/zgeoff/nixie/commit/5dd05ee7c2a8d5c62758f33406cecdd1436e1c6b))
* **geo-391:** propose skills that nixie writes with skill_write ([#415](https://github.com/zgeoff/nixie/issues/415)) ([2e617ad](https://github.com/zgeoff/nixie/commit/2e617ad0a69358b189c34d8a70b47f2d0f3189bb))
* **geo-391:** show a pinned skill catalog in the system prompt ([#413](https://github.com/zgeoff/nixie/issues/413)) ([03f84f6](https://github.com/zgeoff/nixie/commit/03f84f63d663a39d15d7299affec5645974da60a))

## [0.35.1](https://github.com/zgeoff/nixie/compare/v0.35.0...v0.35.1) (2026-10-19)


### Bug Fixes

* **geo-391:** deliver every checker prompt as written ([#410](https://github.com/zgeoff/nixie/issues/410)) ([707dff1](https://github.com/zgeoff/nixie/commit/707dff1f761a6c35dba4abb344f970e2612ae9a6))

## [0.35.0](https://github.com/zgeoff/nixie/compare/v0.34.0...v0.35.0) (2026-10-19)


### Features

* **geo-915:** record the model's reasoning summary and thinking tokens ([#420](https://github.com/zgeoff/nixie/issues/420)) ([2f87974](https://github.com/zgeoff/nixie/commit/2f879740d03ab9969225a131622bdc0338a621f4))


### Bug Fixes

* **geo-1166:** show the writer's model on writer-applied versions ([#423](https://github.com/zgeoff/nixie/issues/423)) ([f636037](https://github.com/zgeoff/nixie/commit/f636037df9fb6ed361fd18303b3b95301b67d562))
* **geo-1447:** report degraded, not unready, while a dependency fails ([#428](https://github.com/zgeoff/nixie/issues/428)) ([06ee24f](https://github.com/zgeoff/nixie/commit/06ee24f9a8469f73f2ffcbad0612baa305ed6299))

## [0.34.0](https://github.com/zgeoff/nixie/compare/v0.33.2...v0.34.0) (2026-10-19)


### Features

* **geo-1358:** warn the conversation before its session compacts ([#408](https://github.com/zgeoff/nixie/issues/408)) ([9d0d72a](https://github.com/zgeoff/nixie/commit/9d0d72aed1b3bdbe19491193d6fb57572e0006bb))

## [0.33.2](https://github.com/zgeoff/nixie/compare/v0.33.1...v0.33.2) (2026-10-18)


### Bug Fixes

* **geo-1359:** abort an impd readiness call that outlasts its timeout ([#404](https://github.com/zgeoff/nixie/issues/404)) ([89b1c83](https://github.com/zgeoff/nixie/commit/89b1c83f54700c9ddc49f24e220d48c6289da135))

## [0.33.1](https://github.com/zgeoff/nixie/compare/v0.33.0...v0.33.1) (2026-10-18)


### Bug Fixes

* **geo-1244:** answer readiness without calling impd per request ([#392](https://github.com/zgeoff/nixie/issues/392)) ([01508f9](https://github.com/zgeoff/nixie/commit/01508f90a935750ebba28cc0911aae54cddfee5d))

## [0.33.0](https://github.com/zgeoff/nixie/compare/v0.32.0...v0.33.0) (2026-10-18)


### Features

* **geo-556:** keep self-notes as their own kind of memory item ([#340](https://github.com/zgeoff/nixie/issues/340)) ([95ab010](https://github.com/zgeoff/nixie/commit/95ab0104a8876943a83945b1c712242f2cf12a50))


### Bug Fixes

* **deps:** pass the web and imp tests on bun 1.4.3 ([#385](https://github.com/zgeoff/nixie/issues/385)) ([f93db14](https://github.com/zgeoff/nixie/commit/f93db145f3250aa941b6cc7ea109dc47cb5e2192))
* **deps:** update patch updates ([#382](https://github.com/zgeoff/nixie/issues/382)) ([bdb3c50](https://github.com/zgeoff/nixie/commit/bdb3c509f93fe2e1a1806042baaf587b8c6903ed))

## [0.32.0](https://github.com/zgeoff/nixie/compare/v0.31.0...v0.32.0) (2026-10-17)


### Features

* **geo-1035:** add the nixie command and document impd names ([#329](https://github.com/zgeoff/nixie/issues/329)) ([a0df5ba](https://github.com/zgeoff/nixie/commit/a0df5ba55cbb13ff505788b1badbe15463d64404))
* **geo-1108:** retry unsent messages and stamp late ones ([#356](https://github.com/zgeoff/nixie/issues/356)) ([5928589](https://github.com/zgeoff/nixie/commit/5928589738b24d6442f5d4475464122abb32cf7d))
* **geo-724:** recognise domestic account numbers in the token check ([#333](https://github.com/zgeoff/nixie/issues/333)) ([68b5380](https://github.com/zgeoff/nixie/commit/68b5380041c07db80490d3e36a25e43def1b0bfb))
* **geo-857:** mark a reset in the conversation ([#358](https://github.com/zgeoff/nixie/issues/358)) ([2929e67](https://github.com/zgeoff/nixie/commit/2929e67f618427440bd44e110dc9eaa21415c61b))
* **geo-913:** pass the profile cache lifetime to the conversation cli ([#335](https://github.com/zgeoff/nixie/issues/335)) ([8da18d3](https://github.com/zgeoff/nixie/commit/8da18d3e301c28a5d5b56ba260cb9b546909d2e4))


### Bug Fixes

* **geo-1151:** seed the conversation turns part from stored errors ([#337](https://github.com/zgeoff/nixie/issues/337)) ([69bacad](https://github.com/zgeoff/nixie/commit/69bacad6eba313e69645dcfeb35fea20ed9b4bbf))
* **geo-1153:** skip a data file that is gone by the time it is read ([#339](https://github.com/zgeoff/nixie/issues/339)) ([5d05b4b](https://github.com/zgeoff/nixie/commit/5d05b4b1115fd9424aa1d7450be92903c9c50d83))
* **geo-1155:** remove a saved offer's key at start after a crash ([#327](https://github.com/zgeoff/nixie/issues/327)) ([4e37520](https://github.com/zgeoff/nixie/commit/4e37520afdd373a6ee6fe6e3eea3bdbae8964cae))
* **geo-1167:** accept a bsb pair whose account digits group otherwise ([#341](https://github.com/zgeoff/nixie/issues/341)) ([0e80430](https://github.com/zgeoff/nixie/commit/0e8043098bbbe1dcb74a8ccaef32828afbf161fb))
* **geo-1215:** fail a turn when the model refuses its credential ([#355](https://github.com/zgeoff/nixie/issues/355)) ([8412a4f](https://github.com/zgeoff/nixie/commit/8412a4f63791ddb834860bcab073c14a2268e62c))
* **geo-1218:** send the preview's model credential as a bearer header ([#350](https://github.com/zgeoff/nixie/issues/350)) ([950488c](https://github.com/zgeoff/nixie/commit/950488c9fe80159fa441e873592707ecf78b2c90))
* **geo-1219:** restart the preview server after a reset ([#359](https://github.com/zgeoff/nixie/issues/359)) ([6fc205e](https://github.com/zgeoff/nixie/commit/6fc205eca9b99a14b317f5fc85cc9a486678af20))
* **geo-1228:** keep the preview's model calls on the broker after any compose command ([#364](https://github.com/zgeoff/nixie/issues/364)) ([a33783c](https://github.com/zgeoff/nixie/commit/a33783c77c514ac18f8e09eb7d98d5406f059c38))
* **geo-556:** read a review reason a later release wrote as other ([#343](https://github.com/zgeoff/nixie/issues/343)) ([e1febca](https://github.com/zgeoff/nixie/commit/e1febcae000f7b0b98d76f71655d4cb0cabcbcca))
* **geo-877:** drop the cached step end a reset removed ([#365](https://github.com/zgeoff/nixie/issues/365)) ([54713d4](https://github.com/zgeoff/nixie/commit/54713d4ae4beb256c270c6b9fd11b1d456833554))


### Performance Improvements

* **geo-1162:** walk the memory export's pages in one loop ([#338](https://github.com/zgeoff/nixie/issues/338)) ([58701c1](https://github.com/zgeoff/nixie/commit/58701c1117fbeddc1f9436f42b2c9a45881b07ed))

## [0.31.0](https://github.com/zgeoff/nixie/compare/v0.30.0...v0.31.0) (2026-10-16)


### Features

* **geo-1124:** export every memory item to one json file ([#325](https://github.com/zgeoff/nixie/issues/325)) ([73680fa](https://github.com/zgeoff/nixie/commit/73680fab03e9b960e7dbfda7968761140a86df1b))

## [0.30.0](https://github.com/zgeoff/nixie/compare/v0.29.0...v0.30.0) (2026-10-16)


### Features

* **geo-1120:** review memory proposals in the web client ([#321](https://github.com/zgeoff/nixie/issues/321)) ([1f75b36](https://github.com/zgeoff/nixie/commit/1f75b36ac774a4f72ec5f550ef00e84c24ea7ee6))
* **geo-1122:** forget a memory item from the view and the cli ([#323](https://github.com/zgeoff/nixie/issues/323)) ([0371819](https://github.com/zgeoff/nixie/commit/037181917bd7104de829183dcaed0f0da46b85fb))
* **geo-533:** read memory items for the memory view ([#306](https://github.com/zgeoff/nixie/issues/306)) ([48851bc](https://github.com/zgeoff/nixie/commit/48851bca2314474acebb38288e180189e62f4be1))
* **geo-533:** retire, restore, pin and unpin from the memory view ([#310](https://github.com/zgeoff/nixie/issues/310)) ([d857622](https://github.com/zgeoff/nixie/commit/d857622e0881f0b7212791128e5d74e07723b589))
* **geo-533:** serve the memory view through the api ([#307](https://github.com/zgeoff/nixie/issues/307)) ([d1346e3](https://github.com/zgeoff/nixie/commit/d1346e30aea0c2eb7acf372ada75f8214db81506))
* **geo-533:** show every memory item in a web memory view ([#309](https://github.com/zgeoff/nixie/issues/309)) ([ebc77d5](https://github.com/zgeoff/nixie/commit/ebc77d5e9c38148bcfd68c8ed9176c2bf27e6a93))


### Bug Fixes

* **geo-1142:** name the impd error in failed turns, keep nixie routed ([#318](https://github.com/zgeoff/nixie/issues/318)) ([9afa077](https://github.com/zgeoff/nixie/commit/9afa0775c2db896bf6d9c9b6658000ce02c1a8dd))
* **geo-1146:** answer the 3 unanswered codex p1 findings ([#320](https://github.com/zgeoff/nixie/issues/320)) ([adbfb8b](https://github.com/zgeoff/nixie/commit/adbfb8b553c9ccc8ad8e01b5a16c96ea15374e07))
* **geo-1156:** keep the conversation page when react restarts its effect ([#324](https://github.com/zgeoff/nixie/issues/324)) ([8c3ac17](https://github.com/zgeoff/nixie/commit/8c3ac176841bb616cb181b9e36a420b28d33e183))

## [0.29.0](https://github.com/zgeoff/nixie/compare/v0.28.0...v0.29.0) (2026-10-16)


### Features

* **geo-1007:** type record kinds through a registry each module fills ([#302](https://github.com/zgeoff/nixie/issues/302)) ([bdf2c86](https://github.com/zgeoff/nixie/commit/bdf2c86680fd69688c3e4c591e01791557586388))
* **geo-1033:** wake in-process readers on a commit bus, not a poll ([#308](https://github.com/zgeoff/nixie/issues/308)) ([0b3259c](https://github.com/zgeoff/nixie/commit/0b3259cea7d0fb1f18af35114d2ff71b06663e28))
* **geo-1073:** retrieve memory items by meaning with a local encoder ([#295](https://github.com/zgeoff/nixie/issues/295)) ([ad08b15](https://github.com/zgeoff/nixie/commit/ad08b154298c62f391c5e881414ee9b0bc215de0))
* **geo-1126:** place matching past messages beside memory items ([#304](https://github.com/zgeoff/nixie/issues/304)) ([9a1c0ad](https://github.com/zgeoff/nixie/commit/9a1c0ad432ee83b09c199c61e919b82916033fbe))
* **geo-496:** add a compose reference recipe for the released images ([#315](https://github.com/zgeoff/nixie/issues/315)) ([24990f5](https://github.com/zgeoff/nixie/commit/24990f54943f942480b859d7de1c025472771036))
* **geo-927:** offer to remember an image and save it on a typed yes ([#299](https://github.com/zgeoff/nixie/issues/299)) ([e232631](https://github.com/zgeoff/nixie/commit/e232631a587680970a5c8804455415e7f97140bc))

## [0.28.0](https://github.com/zgeoff/nixie/compare/v0.27.0...v0.28.0) (2026-10-16)


### ⚠ BREAKING CHANGES

* **geo-1086:** carry the release rules in the published config schema ([#290](https://github.com/zgeoff/nixie/issues/290))

### Features

* **geo-1009:** check each module's table types against its migrations ([#279](https://github.com/zgeoff/nixie/issues/279)) ([e57fe4c](https://github.com/zgeoff/nixie/commit/e57fe4cd27ec5d13243318ad77988d918cc90b00))
* **geo-1039:** decide each session step from one transition table ([#293](https://github.com/zgeoff/nixie/issues/293)) ([9a932de](https://github.com/zgeoff/nixie/commit/9a932de4a4bad6fb118c43fa379b4f0915491bb2))
* **geo-1039:** make nixie's compactor the only compactor ([#291](https://github.com/zgeoff/nixie/issues/291)) ([58c9f55](https://github.com/zgeoff/nixie/commit/58c9f55655cfba3887f2fb3267d13e2951863b31))
* **geo-1039:** serve the control socket from a typed host contract ([#292](https://github.com/zgeoff/nixie/issues/292)) ([f95f7df](https://github.com/zgeoff/nixie/commit/f95f7df0b37b5a5953fcd8a0d77e8e08b61f4f5f))
* **geo-1040:** run one action through the queue on every start ([#274](https://github.com/zgeoff/nixie/issues/274)) ([c8001fe](https://github.com/zgeoff/nixie/commit/c8001fecfd7e01dd45097590af3e148f71b93d10))
* **geo-1041:** publish release.json and a config schema per release ([#278](https://github.com/zgeoff/nixie/issues/278)) ([39783fb](https://github.com/zgeoff/nixie/commit/39783fb0ee28e5b13f46adc9d3ebb2c2181e2a46))
* **geo-1099:** pin each session to the persona it opened under ([#294](https://github.com/zgeoff/nixie/issues/294)) ([c47e26b](https://github.com/zgeoff/nixie/commit/c47e26b8d619e215a63088f4cdc06b22be97538f))
* **geo-923:** add a preview recipe that runs nixie on the test sandbox ([#276](https://github.com/zgeoff/nixie/issues/276)) ([4f3016b](https://github.com/zgeoff/nixie/commit/4f3016b3cc6410039134a7fc0bf444689d9e5faa))
* **geo-923:** select the test sandbox in the configuration ([#273](https://github.com/zgeoff/nixie/issues/273)) ([d0e597f](https://github.com/zgeoff/nixie/commit/d0e597f6142b5d69444ba2ec99c312b8d5f58273))


### Bug Fixes

* **geo-1079:** give each start's queue check an action of its own ([#289](https://github.com/zgeoff/nixie/issues/289)) ([c4b7874](https://github.com/zgeoff/nixie/commit/c4b78746f8973d71fd3c2c85c0e9bb5c6bbb8829))
* **geo-1086:** carry the release rules in the published config schema ([#290](https://github.com/zgeoff/nixie/issues/290)) ([c1330c0](https://github.com/zgeoff/nixie/commit/c1330c02a5dc878347380fb168cff3c8f071a976))
* **geo-1094:** count an is_error result as a failed bench turn ([#296](https://github.com/zgeoff/nixie/issues/296)) ([fd42d3e](https://github.com/zgeoff/nixie/commit/fd42d3ee55798a1ebf808ef18a1af74c06172669))
* **geo-1096:** bind the preview origin on every interface by default ([#297](https://github.com/zgeoff/nixie/issues/297)) ([d9bfaca](https://github.com/zgeoff/nixie/commit/d9bfacadb96f35b1450cf99938fa0388ca35e007))
* **sandbox-imp:** accept impd 2, which kept the 1.6 wire api ([#298](https://github.com/zgeoff/nixie/issues/298)) ([1cf26cd](https://github.com/zgeoff/nixie/commit/1cf26cd528f8bb784822e4c4f41a1894f42563b1))

## [0.27.0](https://github.com/zgeoff/nixie/compare/v0.26.0...v0.27.0) (2026-10-15)


### Features

* **geo-953:** show a tiny arrow on a summary marker that opens ([#267](https://github.com/zgeoff/nixie/issues/267)) ([2feb6f6](https://github.com/zgeoff/nixie/commit/2feb6f635e9987c40b4a44501d998d51b89f289a))


### Bug Fixes

* **geo-950:** cap a session's image count beside its image bytes ([#268](https://github.com/zgeoff/nixie/issues/268)) ([ea38551](https://github.com/zgeoff/nixie/commit/ea38551b7b7ca1255edc74f8c8bf150f9d7033fb))

## [0.26.0](https://github.com/zgeoff/nixie/compare/v0.25.0...v0.26.0) (2026-10-15)


### Features

* **geo-926:** attach images to a message ([#261](https://github.com/zgeoff/nixie/issues/261)) ([d3f27b6](https://github.com/zgeoff/nixie/commit/d3f27b6912b20ec980e3bcd61fb1663a707eca9c))

## [0.25.0](https://github.com/zgeoff/nixie/compare/v0.24.0...v0.25.0) (2026-10-15)


### Features

* **geo-944:** pin the summary marker closed as the compaction rule ([#264](https://github.com/zgeoff/nixie/issues/264)) ([5f0f8c5](https://github.com/zgeoff/nixie/commit/5f0f8c5e00ee226c6d38b0f2f5fd92dc56f6b2d5))

## [0.24.0](https://github.com/zgeoff/nixie/compare/v0.23.0...v0.24.0) (2026-10-15)


### Features

* **geo-873:** compact the conversation with nixie's own summary ([#258](https://github.com/zgeoff/nixie/issues/258)) ([accd7ba](https://github.com/zgeoff/nixie/commit/accd7ba7affb93ff00af2c7cd4a6bf0972c95923))


### Bug Fixes

* **geo-932:** correct the headless pass counts and bound each read ([#262](https://github.com/zgeoff/nixie/issues/262)) ([e399bac](https://github.com/zgeoff/nixie/commit/e399bacc845f5795bb6524aa589fb7e327d785fe))
* **geo-935:** keep a failed overflow summary in the log ([#263](https://github.com/zgeoff/nixie/issues/263)) ([7d56b08](https://github.com/zgeoff/nixie/commit/7d56b08b168dbbc92cd50bfecab022ada16de900))

## [0.23.0](https://github.com/zgeoff/nixie/compare/v0.22.0...v0.23.0) (2026-10-15)


### Features

* **geo-557:** forget a message or a reply from the client ([#236](https://github.com/zgeoff/nixie/issues/236)) ([c8d79d8](https://github.com/zgeoff/nixie/commit/c8d79d8e5c41822094822309b94f94069aabb68f))
* **geo-783:** take a reason when you reject a memory proposal ([#254](https://github.com/zgeoff/nixie/issues/254)) ([3f77833](https://github.com/zgeoff/nixie/commit/3f77833b2c47961d775f15251bb39cc1901d8455))
* **geo-914:** price 1-hour cache writes at their own profile price ([#252](https://github.com/zgeoff/nixie/issues/252)) ([206a352](https://github.com/zgeoff/nixie/commit/206a352527a74e189902908438d1949937743a0a))


### Bug Fixes

* **geo-895:** render the spike's messages as production does ([#248](https://github.com/zgeoff/nixie/issues/248)) ([413bd52](https://github.com/zgeoff/nixie/commit/413bd523b711b37b580081b69e22fd8ecde0768f))
* **geo-918:** skip format-codemod for files that .formatignore ignores ([#249](https://github.com/zgeoff/nixie/issues/249)) ([a759ff3](https://github.com/zgeoff/nixie/commit/a759ff318abbebb06130219a762afbbbe24e302b))
* **geo-920:** count a non-string connection as invalid ([#255](https://github.com/zgeoff/nixie/issues/255)) ([575d7fc](https://github.com/zgeoff/nixie/commit/575d7fc6eda63a728857f0c9fadcea716f15efb0))
* **geo-921:** keep sign-in on a launch from the app icon ([#256](https://github.com/zgeoff/nixie/issues/256)) ([5a6b869](https://github.com/zgeoff/nixie/commit/5a6b8693e274a873820e79d1ab98b366e5af8848))
* **geo-925:** drop a forgotten message from the outbox ([#253](https://github.com/zgeoff/nixie/issues/253)) ([d991c61](https://github.com/zgeoff/nixie/commit/d991c61066ca071f9f7fbcd6efd8c599001700be))

## [0.22.0](https://github.com/zgeoff/nixie/compare/v0.21.0...v0.22.0) (2026-10-15)


### Features

* **geo-511:** add log levels and a configured threshold ([#242](https://github.com/zgeoff/nixie/issues/242)) ([9365e85](https://github.com/zgeoff/nixie/commit/9365e85b9d4a635d466cc8fb16426c1135950b0e))
* **geo-785:** list memory changes in the events block ([#243](https://github.com/zgeoff/nixie/issues/243)) ([b746a1b](https://github.com/zgeoff/nixie/commit/b746a1b9074c006b7f3286e884a17771c2fa9c6a))
* **geo-866:** report the account name in the connector health check ([#234](https://github.com/zgeoff/nixie/issues/234)) ([11e3a7c](https://github.com/zgeoff/nixie/commit/11e3a7ceaf7247773f439e134cf43e5bc86d702d))
* **geo-883:** pass the result's terminal reason to the host ([#233](https://github.com/zgeoff/nixie/issues/233)) ([f6f1873](https://github.com/zgeoff/nixie/commit/f6f187314102badcde7b53c513271696a9bd278b))


### Bug Fixes

* **geo-831:** run the consolidator on a list cut at its budget ([#241](https://github.com/zgeoff/nixie/issues/241)) ([6aa3bbd](https://github.com/zgeoff/nixie/commit/6aa3bbd264e50a1aa827b283774646af2cc65814))
* **geo-864:** end a waiting fake forward when its test finishes ([#244](https://github.com/zgeoff/nixie/issues/244)) ([b026a21](https://github.com/zgeoff/nixie/commit/b026a216355d9fb74f529e61e4b1f96d49de5c39))
* **geo-878:** bind ratings past a turn note's recall ([#232](https://github.com/zgeoff/nixie/issues/232)) ([70a853e](https://github.com/zgeoff/nixie/commit/70a853e12132fecaac8063bb78cbe4ca2d7d3a79))
* **geo-884:** keep the turn boundary off the cli's overflow message ([#238](https://github.com/zgeoff/nixie/issues/238)) ([b7b5811](https://github.com/zgeoff/nixie/commit/b7b58117df1d54f1ee46a5d0922e5bb3c0394e8c))
* **geo-885:** refuse a context cap past the cli's assumed window ([#230](https://github.com/zgeoff/nixie/issues/230)) ([ff1e45e](https://github.com/zgeoff/nixie/commit/ff1e45eda648a50e3273adcd6d88e0189ad2b53e))

## [0.21.0](https://github.com/zgeoff/nixie/compare/v0.20.0...v0.21.0) (2026-10-14)


### Features

* **geo-870:** lead each message stamp with its event id ([#214](https://github.com/zgeoff/nixie/issues/214)) ([02215cb](https://github.com/zgeoff/nixie/commit/02215cbc9384d0287e5b43661f6c4779f0536dd8))
* **geo-871:** render every nixie block as a system-message element ([#222](https://github.com/zgeoff/nixie/issues/222)) ([ea53270](https://github.com/zgeoff/nixie/commit/ea53270718ca171b78cad1d0ac1f51d3ac29ed0c))
* **geo-872:** open every session from one builder ([#225](https://github.com/zgeoff/nixie/issues/225)) ([1fd7956](https://github.com/zgeoff/nixie/commit/1fd79563778519772cc3e55874139837c25c740c))


### Bug Fixes

* **geo-492:** refuse a queued call from a step that lost its claim ([#223](https://github.com/zgeoff/nixie/issues/223)) ([366730f](https://github.com/zgeoff/nixie/commit/366730f9476b45dd31873f5fcc6ba468da1b1b70))
* **geo-501:** retry a refused definitions seed within seconds ([#221](https://github.com/zgeoff/nixie/issues/221)) ([881a5db](https://github.com/zgeoff/nixie/commit/881a5db8ba6c6b61b4a2f240b733b7508a260837))
* **geo-515:** close a page's partial step and unnest a linked image ([#220](https://github.com/zgeoff/nixie/issues/220)) ([7981782](https://github.com/zgeoff/nixie/commit/7981782ab6d5d1cdb9f035c1c1483381be46cc6e))
* **geo-566:** check the writer lease at the time the publish runs ([#224](https://github.com/zgeoff/nixie/issues/224)) ([9319a43](https://github.com/zgeoff/nixie/commit/9319a4342abc19873e1027b68ed8e79039cbf7d5))

## [0.20.0](https://github.com/zgeoff/nixie/compare/v0.19.0...v0.20.0) (2026-10-14)


### Features

* **geo-784:** say what changed for the conversation on a restart ([#208](https://github.com/zgeoff/nixie/issues/208)) ([4bd3775](https://github.com/zgeoff/nixie/commit/4bd3775754716ac74160459056cd09c856cdecf3))
* **geo-802:** let the model rate the memories it was given ([#212](https://github.com/zgeoff/nixie/issues/212)) ([428b1bb](https://github.com/zgeoff/nixie/commit/428b1bbd03a3cd6359396d06c91461bd69ef2183))
* **geo-850:** seal the consolidation summary and show it in the diff ([#209](https://github.com/zgeoff/nixie/issues/209)) ([799b7a7](https://github.com/zgeoff/nixie/commit/799b7a7763bd13ea2d9a4663fa5de33394c3d343))
* **geo-856:** add the reset command that keeps the device sessions ([#213](https://github.com/zgeoff/nixie/issues/213)) ([78e67a5](https://github.com/zgeoff/nixie/commit/78e67a522628d2d0cb005d603defe05c4d66de0a))

## [0.19.0](https://github.com/zgeoff/nixie/compare/v0.18.0...v0.19.0) (2026-10-14)


### Features

* **geo-776:** show where each memory came from in plain words ([#197](https://github.com/zgeoff/nixie/issues/197)) ([7226762](https://github.com/zgeoff/nixie/commit/7226762f6828be069dfd1e9d0148a00f05ef7760))
* **geo-852:** stamp timer and outcome inputs, drop reply-times ([#205](https://github.com/zgeoff/nixie/issues/205)) ([cbd70f8](https://github.com/zgeoff/nixie/commit/cbd70f8c825dc526a2aad61197fbd741cde22122))


### Bug Fixes

* **geo-854:** wake the imp before a turn so its tool route listens again ([#204](https://github.com/zgeoff/nixie/issues/204)) ([7596eb2](https://github.com/zgeoff/nixie/commit/7596eb2cc29a2f8e91fef3f19827ad5c6fc023ff))

## [0.18.0](https://github.com/zgeoff/nixie/compare/v0.17.0...v0.18.0) (2026-10-14)


### Features

* **geo-838:** keep each item's own words in the consolidation pass ([#200](https://github.com/zgeoff/nixie/issues/200)) ([c44aa9e](https://github.com/zgeoff/nixie/commit/c44aa9e2b660c18807a5719ae1ffd6c5b1e82ba9))
* **geo-851:** resolve deployment references in the owner's pronouns ([#202](https://github.com/zgeoff/nixie/issues/202)) ([ccc8afd](https://github.com/zgeoff/nixie/commit/ccc8afdca4170ecc83cf43b1b3629bd62ef70b7c))

## [0.17.0](https://github.com/zgeoff/nixie/compare/v0.16.0...v0.17.0) (2026-10-14)


### Features

* **geo-747:** let the conversation read its own event log ([#199](https://github.com/zgeoff/nixie/issues/199)) ([5eb7143](https://github.com/zgeoff/nixie/commit/5eb7143dac9d745e9671687d8275a3ea6bf52ba0))
* **geo-793:** tell the model why a memory write became a proposal ([#196](https://github.com/zgeoff/nixie/issues/196)) ([9c8cca2](https://github.com/zgeoff/nixie/commit/9c8cca2dd39e8a27c9c9b23d81f2b2248d82fd76))
* **geo-833:** let the conversation read and comment on the memory diff ([#195](https://github.com/zgeoff/nixie/issues/195)) ([28c9203](https://github.com/zgeoff/nixie/commit/28c9203170b9ce3043e591c217a4b717c0851528))

## [0.16.0](https://github.com/zgeoff/nixie/compare/v0.15.0...v0.16.0) (2026-10-14)


### Features

* **geo-763:** name the owner in the memory writer and checker prompts ([#192](https://github.com/zgeoff/nixie/issues/192)) ([57ceb07](https://github.com/zgeoff/nixie/commit/57ceb07f6640737a1e301d0945d4bc544a554a78))
* **geo-834:** tell a resumed session when its last replies were sent ([#194](https://github.com/zgeoff/nixie/issues/194)) ([0ebf2ed](https://github.com/zgeoff/nixie/commit/0ebf2ed9bb262973defc193b08a5be7baba32bf5))


### Bug Fixes

* **geo-766:** count a keyboard's split of a run-together word as typed ([#190](https://github.com/zgeoff/nixie/issues/190)) ([4b0cfb7](https://github.com/zgeoff/nixie/commit/4b0cfb7b9e712ea08a9558e1d2a685ac1266b92b))
* **geo-835:** name the image impd refuses and test start on held images ([#193](https://github.com/zgeoff/nixie/issues/193)) ([4696bcb](https://github.com/zgeoff/nixie/commit/4696bcba9eeeee9668b2437d10e164f25cae8d4b))

## [0.15.0](https://github.com/zgeoff/nixie/compare/v0.14.1...v0.15.0) (2026-10-14)


### Features

* **geo-777:** give memory items short ids the model reads ([#186](https://github.com/zgeoff/nixie/issues/186)) ([beda44c](https://github.com/zgeoff/nixie/commit/beda44c167343ab3f90307f784ae9fbe7d0a554e))
* **geo-791:** propose a weekly memory consolidation diff for review ([#184](https://github.com/zgeoff/nixie/issues/184)) ([0bd5f41](https://github.com/zgeoff/nixie/commit/0bd5f41aeb7b25f3a350acc6e8a3e69b0a9deff3))


### Bug Fixes

* **geo-823:** reconnect once to the tool server before a turn starts ([#189](https://github.com/zgeoff/nixie/issues/189)) ([aa192ae](https://github.com/zgeoff/nixie/commit/aa192aedb3c438aa3c13a46bd810213f8ae4fd78))

## [0.14.1](https://github.com/zgeoff/nixie/compare/v0.14.0...v0.14.1) (2026-10-13)


### Bug Fixes

* **geo-824:** stamp each history reply in the local time of its message ([#183](https://github.com/zgeoff/nixie/issues/183)) ([ec833f3](https://github.com/zgeoff/nixie/commit/ec833f3cf51090b2deda1b7217310f1427ec5efa))

## [0.14.0](https://github.com/zgeoff/nixie/compare/v0.13.0...v0.14.0) (2026-10-13)


### Features

* **geo-779:** show how full the context is and mark each compaction ([#176](https://github.com/zgeoff/nixie/issues/176)) ([29aa1cc](https://github.com/zgeoff/nixie/commit/29aa1cc584c23c3d9ba12f09ee0eae452dde41f1))
* **geo-790:** edit, retire, restore and pin a memory item from the host ([#179](https://github.com/zgeoff/nixie/issues/179)) ([a816a3b](https://github.com/zgeoff/nixie/commit/a816a3bea330d68fc14dbd19ac4c6f159a23af8a))
* **geo-799:** show what each turn was given ([#172](https://github.com/zgeoff/nixie/issues/172)) ([654572a](https://github.com/zgeoff/nixie/commit/654572a748dd98960d77fd01ad0eecdeb7058d2f))
* **geo-817:** read the owner's name from the secrets file by reference ([#181](https://github.com/zgeoff/nixie/issues/181)) ([593a4fc](https://github.com/zgeoff/nixie/commit/593a4fcbe324146bc8f25a1682e8ca581bae95ac))


### Bug Fixes

* **geo-810:** keep the recalls after a compaction as delivered ([#178](https://github.com/zgeoff/nixie/issues/178)) ([6273869](https://github.com/zgeoff/nixie/commit/62738693bb5256ea120850538433f345d5b0fe5a))
* **geo-815:** report the forget scan as incomplete when it cannot read a file ([#175](https://github.com/zgeoff/nixie/issues/175)) ([8c53c42](https://github.com/zgeoff/nixie/commit/8c53c4218d81a9138334ec0bd05526b581a900da))
* **geo-818:** hide cached memory text until a fresh read succeeds ([#180](https://github.com/zgeoff/nixie/issues/180)) ([1205c08](https://github.com/zgeoff/nixie/commit/1205c0899f70d0bf86b18d9ff881e78a311515f6))

## [0.13.0](https://github.com/zgeoff/nixie/compare/v0.12.0...v0.13.0) (2026-10-13)


### Features

* **geo-479:** keep the conversation answering after failed turns ([#166](https://github.com/zgeoff/nixie/issues/166)) ([0333b38](https://github.com/zgeoff/nixie/commit/0333b380863208773f17d43daf12c5c3d99ceddc))
* **geo-755:** log the revision and content hash a seed put in force ([#170](https://github.com/zgeoff/nixie/issues/170)) ([5a73269](https://github.com/zgeoff/nixie/commit/5a732695cde8b087bcc4753a86d8244fd4f07828))
* **geo-774:** show why a task step failed in the web view and the log ([#157](https://github.com/zgeoff/nixie/issues/157)) ([8080160](https://github.com/zgeoff/nixie/commit/8080160080f7a604f0dcba9318662a5007635901))
* **geo-778:** add a dark theme that follows the system setting ([#153](https://github.com/zgeoff/nixie/issues/153)) ([b3e9fdf](https://github.com/zgeoff/nixie/commit/b3e9fdf264ed3abaf6a477140f9d4a7f66f7d42c))
* **geo-780:** add the time tool and a time zone on each message ([#155](https://github.com/zgeoff/nixie/issues/155)) ([9393135](https://github.com/zgeoff/nixie/commit/9393135feec02f5cbf26653f2ac574db806d80ef))
* **geo-781:** show the model when each of your messages was sent ([#162](https://github.com/zgeoff/nixie/issues/162)) ([14f71b2](https://github.com/zgeoff/nixie/commit/14f71b2ba024bd8e277736de9b49bdef310f786c))
* **geo-782:** tell the conversation what happened outside it ([#158](https://github.com/zgeoff/nixie/issues/158)) ([2f3cafd](https://github.com/zgeoff/nixie/commit/2f3cafdace7c1db0ab1ee282b0f960c78e674df3))
* **geo-787:** mark the text you pasted or dropped in your messages ([#169](https://github.com/zgeoff/nixie/issues/169)) ([6cdc045](https://github.com/zgeoff/nixie/commit/6cdc04556c6a5cb8ca4aa1439adf56d10be1deaf))
* **geo-788:** list the memory proposals that still wait for review ([#171](https://github.com/zgeoff/nixie/issues/171)) ([b941a5b](https://github.com/zgeoff/nixie/commit/b941a5b5355a237199f68e7e0faee6cbea5f2c16))
* **geo-789:** give memory edits their own tool, memory.edit ([#154](https://github.com/zgeoff/nixie/issues/154)) ([f2bb867](https://github.com/zgeoff/nixie/commit/f2bb867eef2e3d2f26bd6e81ae2ca4a206d74971))
* **geo-796:** show the device session each message came from ([#173](https://github.com/zgeoff/nixie/issues/173)) ([726f3d8](https://github.com/zgeoff/nixie/commit/726f3d84ba48749a4f5ff3d9279b4b17d97df231))
* **geo-798:** make the web client installable as an app ([#160](https://github.com/zgeoff/nixie/issues/160)) ([045163a](https://github.com/zgeoff/nixie/commit/045163a1afaa131130e1dd5d6c6943ecaf70bac3))
* **geo-800:** leave out memories the session already holds ([#161](https://github.com/zgeoff/nixie/issues/161)) ([6b58d02](https://github.com/zgeoff/nixie/commit/6b58d022fa3fd020041e9f624ad11cd0a68e481b))
* **geo-801:** leave the owner's and the agent's names out of retrieval ([#165](https://github.com/zgeoff/nixie/issues/165)) ([76109c0](https://github.com/zgeoff/nixie/commit/76109c0ff03c74287a2b30e174f41531dbdb2f9a))
* **geo-805:** split the memory writer's edit from remember ([#163](https://github.com/zgeoff/nixie/issues/163)) ([d7a22c9](https://github.com/zgeoff/nixie/commit/d7a22c9c60b57fa16b70cf85760daa6a522842de))


### Bug Fixes

* **geo-551:** price a cold first batch and score an ended class in the spike ([#164](https://github.com/zgeoff/nixie/issues/164)) ([c2ee32c](https://github.com/zgeoff/nixie/commit/c2ee32c276b9dd72f844150501576a233e4c657d))
* **geo-553:** read every file to its end in the forget scan ([#168](https://github.com/zgeoff/nixie/issues/168)) ([d7e23c5](https://github.com/zgeoff/nixie/commit/d7e23c557041574177a352a4d1a74bdb1110481a))

## [0.12.0](https://github.com/zgeoff/nixie/compare/v0.11.0...v0.12.0) (2026-10-13)


### Features

* **geo-745:** merge a repeated memory proposal into the pending one ([#149](https://github.com/zgeoff/nixie/issues/149)) ([56d754a](https://github.com/zgeoff/nixie/commit/56d754ab58d4bebae9ebf72a0e64986025cc6352))
* **geo-752:** show memory as the model's own, with how it came up ([#151](https://github.com/zgeoff/nixie/issues/151)) ([af20a9d](https://github.com/zgeoff/nixie/commit/af20a9df5e8b74a2e54dc10f61c014437eb7ef63))


### Bug Fixes

* **geo-765:** leave function words out of the memory retrieval query ([#150](https://github.com/zgeoff/nixie/issues/150)) ([52e8efb](https://github.com/zgeoff/nixie/commit/52e8efb8a0bdd2c87874b3653d81701eadd8b5ad))

## [0.11.0](https://github.com/zgeoff/nixie/compare/v0.10.0...v0.11.0) (2026-10-13)


### Features

* **geo-744:** log each definitions probe so a quiet log shows life ([#145](https://github.com/zgeoff/nixie/issues/145)) ([aba620a](https://github.com/zgeoff/nixie/commit/aba620a6637b45040b7345180da59f49cbe5db0b))

## [0.10.0](https://github.com/zgeoff/nixie/compare/v0.9.0...v0.10.0) (2026-10-13)


### Features

* **geo-746:** answer memory proposals through host commands ([#143](https://github.com/zgeoff/nixie/issues/143)) ([f7e4924](https://github.com/zgeoff/nixie/commit/f7e4924cba9f09312cfdce36caf192ea3bf31fc4))

## [0.9.0](https://github.com/zgeoff/nixie/compare/v0.8.0...v0.9.0) (2026-10-13)


### Features

* **geo-567:** mark the first turn of a new or rebuilt session ([#141](https://github.com/zgeoff/nixie/issues/141)) ([9adb5fb](https://github.com/zgeoff/nixie/commit/9adb5fb8ef2ad61f954f78f679abdefd7661f288))


### Bug Fixes

* **geo-751:** apply the retrieval score floor in a small memory index ([#142](https://github.com/zgeoff/nixie/issues/142)) ([33494b1](https://github.com/zgeoff/nixie/commit/33494b197abfa71dfee0db1d3a10cb7e24e17b26))
* **geo-756:** recheck a proposed write's item before the batch publishes ([#144](https://github.com/zgeoff/nixie/issues/144)) ([9ca5223](https://github.com/zgeoff/nixie/commit/9ca5223ffc0e0a28bef51a62f444eaf5f5e7b179))

## [0.8.0](https://github.com/zgeoff/nixie/compare/v0.7.0...v0.8.0) (2026-10-13)


### Features

* **geo-741:** gate writer batches so the memory writer runs ([#138](https://github.com/zgeoff/nixie/issues/138)) ([39ef5a8](https://github.com/zgeoff/nixie/commit/39ef5a874b9fd0e16a0efb8a67ac15b6887e7885))


### Bug Fixes

* **geo-754:** raise the checker timeout to 20 s and log its timings ([#140](https://github.com/zgeoff/nixie/issues/140)) ([fa026c3](https://github.com/zgeoff/nixie/commit/fa026c39d85d0d4c2d17e20408f74c76e77081f5))

## [0.7.0](https://github.com/zgeoff/nixie/compare/v0.6.2...v0.7.0) (2026-10-13)


### Features

* **geo-531:** let the batch harness read turns from a file ([#136](https://github.com/zgeoff/nixie/issues/136)) ([09d509a](https://github.com/zgeoff/nixie/commit/09d509a1706396a72155aff85be67c00a25c1592))
* **geo-535:** keep every nixie sandbox out of impd's backups ([#132](https://github.com/zgeoff/nixie/issues/132)) ([d4a4a05](https://github.com/zgeoff/nixie/commit/d4a4a05d7d6dcfa74369f1a7de43586a8e09b286))
* **geo-737:** give the conversation the memory tools ([#134](https://github.com/zgeoff/nixie/issues/134)) ([2aaee75](https://github.com/zgeoff/nixie/commit/2aaee750b81380bf1eab747b7c77dff274a09320))


### Bug Fixes

* **geo-735:** move to imp-client 1.0.0 to speak impd 1.0 ([#135](https://github.com/zgeoff/nixie/issues/135)) ([ea8ca7d](https://github.com/zgeoff/nixie/commit/ea8ca7d64a1fe6907a7e35aa9ad73dd6534ac059))

## [0.6.2](https://github.com/zgeoff/nixie/compare/v0.6.1...v0.6.2) (2026-10-12)


### Bug Fixes

* **geo-733:** move to imp-client 0.42.0 to speak impd 0.42 ([#130](https://github.com/zgeoff/nixie/issues/130)) ([4a74538](https://github.com/zgeoff/nixie/commit/4a74538a1e8d301e09677f7f7c17023246b54130))

## [0.6.1](https://github.com/zgeoff/nixie/compare/v0.6.0...v0.6.1) (2026-10-12)


### Bug Fixes

* **geo-731:** give the writer and checker sandboxes a 4096 mib disk ([#128](https://github.com/zgeoff/nixie/issues/128)) ([2198690](https://github.com/zgeoff/nixie/commit/219869090e9cdc3d0472847334bb43f33fdaa870))

## [0.6.0](https://github.com/zgeoff/nixie/compare/v0.5.0...v0.6.0) (2026-10-12)


### Features

* **geo-529:** add the memory store and its operations ([#120](https://github.com/zgeoff/nixie/issues/120)) ([d79ce1a](https://github.com/zgeoff/nixie/commit/d79ce1a854549d36c3809c85a6416cbb2ad1ee55))
* **geo-530:** gate memory writes behind the user's typed words ([#124](https://github.com/zgeoff/nixie/issues/124)) ([b034132](https://github.com/zgeoff/nixie/commit/b034132c1441b007c7843d6cb1c35eee99d17c1a))
* **geo-531:** add the batched memory writer and its catch-up ([#125](https://github.com/zgeoff/nixie/issues/125)) ([4d4773c](https://github.com/zgeoff/nixie/commit/4d4773c75b592cda0afd534d76f0e98554e2a0de))
* **geo-532:** put memory in each turn and rebuild lost sessions ([#122](https://github.com/zgeoff/nixie/issues/122)) ([5bad1e7](https://github.com/zgeoff/nixie/commit/5bad1e7057dd463a380bc10abf2db43ab9e58dda))
* **geo-576:** carry the conversation session into a replaced sandbox ([#126](https://github.com/zgeoff/nixie/issues/126)) ([47ce7c9](https://github.com/zgeoff/nixie/commit/47ce7c9ebaab97aa883d06dd299e57c8c9a74394))


### Bug Fixes

* **geo-530:** finish a key store checkpoint a reader blocked ([#127](https://github.com/zgeoff/nixie/issues/127)) ([74d6f25](https://github.com/zgeoff/nixie/commit/74d6f254ebf51f6d5aaf090dec9f330e6bd09c2e))

## [0.5.0](https://github.com/zgeoff/nixie/compare/v0.4.0...v0.5.0) (2026-10-12)


### Features

* **geo-550:** cap the conversation context per model profile ([#114](https://github.com/zgeoff/nixie/issues/114)) ([2c5ece3](https://github.com/zgeoff/nixie/commit/2c5ece3334e874c1aed8f5f1990fab95307470ca))


### Bug Fixes

* **geo-549:** reconnect at once when the page wakes during a backoff ([#115](https://github.com/zgeoff/nixie/issues/115)) ([e65ec77](https://github.com/zgeoff/nixie/commit/e65ec770b4bef63190c5611066f5a374c2d462b8))

## [0.4.0](https://github.com/zgeoff/nixie/compare/v0.3.0...v0.4.0) (2026-10-12)


### Features

* **geo-524:** add a spinner, follow-scroll and a top output toggle ([#110](https://github.com/zgeoff/nixie/issues/110)) ([5f39b29](https://github.com/zgeoff/nixie/commit/5f39b295395cf45fc9dcd464c63bc31328031f37))
* **geo-525:** read a page's main content and report a bot challenge ([#111](https://github.com/zgeoff/nixie/issues/111)) ([be2df08](https://github.com/zgeoff/nixie/commit/be2df08c2722073d8cd44c3cc375e0c90d11b9ed))


### Bug Fixes

* **geo-523:** keep live updates working behind content blockers ([#109](https://github.com/zgeoff/nixie/issues/109)) ([fb10593](https://github.com/zgeoff/nixie/commit/fb10593f86d5a4483ee8dac3ba4473599583d63e))
* **geo-538:** keep each sticky toggle inside its own value ([#113](https://github.com/zgeoff/nixie/issues/113)) ([96730a5](https://github.com/zgeoff/nixie/commit/96730a58ccc4596e567a60647b9c27254f513414))

## [0.3.0](https://github.com/zgeoff/nixie/compare/v0.2.0...v0.3.0) (2026-10-12)


### Features

* **geo-503:** reconnect a live stream that dies without closing ([#84](https://github.com/zgeoff/nixie/issues/84)) ([cbf8a59](https://github.com/zgeoff/nixie/commit/cbf8a597078ed2f1fc770785d029c25f9d4eabc3))
* **geo-504:** move the web client to panda css and the react compiler ([#80](https://github.com/zgeoff/nixie/issues/80)) ([75b8aa3](https://github.com/zgeoff/nixie/commit/75b8aa33d503f5f1d30b69ab247a4ab53414203c))
* **geo-505:** fold each step into one line that names its tools ([#86](https://github.com/zgeoff/nixie/issues/86)) ([86b197f](https://github.com/zgeoff/nixie/commit/86b197fe976980bcf1a831cf8ceddeb1bca20388))
* **geo-506:** render replies as markdown with inert html and safe links ([#90](https://github.com/zgeoff/nixie/issues/90)) ([cb44c55](https://github.com/zgeoff/nixie/commit/cb44c55520e7d35cbb6e30920bd7635bca697f45))


### Bug Fixes

* **geo-493:** retry the wal switch when connections open a new file ([#85](https://github.com/zgeoff/nixie/issues/85)) ([598cbfe](https://github.com/zgeoff/nixie/commit/598cbfe86442c63ff136d574bbc087b05e343d7e))

## [0.2.0](https://github.com/zgeoff/nixie/compare/v0.1.0...v0.2.0) (2026-10-11)


### Features

* **geo-332:** add the kubernetes manifests and the live checks ([#73](https://github.com/zgeoff/nixie/issues/73)) ([eec39c4](https://github.com/zgeoff/nixie/commit/eec39c4e623b8fb11160b95c1e1cc6f0d8a59410))


### Bug Fixes

* **geo-500:** match an image impd built by the digest its ref pins ([#75](https://github.com/zgeoff/nixie/issues/75)) ([4b7fbf3](https://github.com/zgeoff/nixie/commit/4b7fbf380c4447a332ab57819307a5e641757b65))

## 0.1.0 (2026-10-11)


### Features

* **contract:** add the slice 1 orpc contract and paste-span logic ([#44](https://github.com/zgeoff/nixie/issues/44)) ([c26b25b](https://github.com/zgeoff/nixie/commit/c26b25b8861d7b67f9521c35970a362d58022dfd))
* **db:** add the sqlite dialect, migrations and the single writer ([#43](https://github.com/zgeoff/nixie/issues/43)) ([5174e55](https://github.com/zgeoff/nixie/commit/5174e55335472ac6523fa0940bd6984a5de87afc))
* **definitions:** add the path source, persona seed and snapshot hash ([#48](https://github.com/zgeoff/nixie/issues/48)) ([0fc981b](https://github.com/zgeoff/nixie/commit/0fc981b3c4ebffd1d17cb33330594eda56ec0332))
* **definitions:** read only the known definitions paths ([#53](https://github.com/zgeoff/nixie/issues/53)) ([04616d8](https://github.com/zgeoff/nixie/commit/04616d83ae8a6ab2e25d36b73fe4b3e377d107d2))
* **geo-325:** serve the contract with device sessions and a live stream ([#64](https://github.com/zgeoff/nixie/issues/64)) ([76e7472](https://github.com/zgeoff/nixie/commit/76e7472a6697bf04fe60045e398e0edcc3cde903))
* **geo-327:** fetch one public page through the web fetch sandbox ([#65](https://github.com/zgeoff/nixie/issues/65)) ([c2ece9a](https://github.com/zgeoff/nixie/commit/c2ece9ab4c00a7486e13f74b4286e7fd055431f3))
* **geo-328:** run conversation turns through the agent sdk in a guest ([#66](https://github.com/zgeoff/nixie/issues/66)) ([089a4eb](https://github.com/zgeoff/nixie/commit/089a4ebbfcca1d5ee6b8c9557c0246e5698aca95))
* **geo-329:** add the crash harness and the slice 1 crash tests ([#69](https://github.com/zgeoff/nixie/issues/69)) ([c6233ca](https://github.com/zgeoff/nixie/commit/c6233cabc92f41f83a02beac70fe8fbcd67226c3))
* **geo-330:** wire the server, health and the nixie image ([#70](https://github.com/zgeoff/nixie/issues/70)) ([605a825](https://github.com/zgeoff/nixie/commit/605a8257b18fcfc2bd559dfbde8f85fef9bac1dc))
* **geo-331:** add the release pipeline ([#71](https://github.com/zgeoff/nixie/issues/71)) ([5329274](https://github.com/zgeoff/nixie/commit/5329274cbf7cc9280accd68a3dd7fcdfdad0595e))
* **log:** add the record envelope, record keys and projections ([#45](https://github.com/zgeoff/nixie/issues/45)) ([7e2310a](https://github.com/zgeoff/nixie/commit/7e2310a15f6b9b43e490280236e42fe6594e7353))
* **sandbox:** add the sandbox interface, imp adapter and process double ([#50](https://github.com/zgeoff/nixie/issues/50)) ([f991f43](https://github.com/zgeoff/nixie/commit/f991f43e7758ff0cf3608a89e3a0e03feff2afdd))
* **spikes:** add the event log spike on sqlite and postgres ([#13](https://github.com/zgeoff/nixie/issues/13)) ([a0aa9f2](https://github.com/zgeoff/nixie/commit/a0aa9f2da7d42d36e7af48acc35862216abdc8f6))
* **spikes:** add the model-eval spike for chat, memory, and tools ([#7](https://github.com/zgeoff/nixie/issues/7)) ([c937457](https://github.com/zgeoff/nixie/commit/c9374578baac11b022f50398409bb82862608491))
* **spikes:** forward the device session through a separate start server ([#26](https://github.com/zgeoff/nixie/issues/26)) ([1483736](https://github.com/zgeoff/nixie/commit/148373673ab07e4be7693ea1ac5ef0d27aeec82a))
* **spikes:** measure agent sdk time to first token ([#12](https://github.com/zgeoff/nixie/issues/12)) ([79b7cd1](https://github.com/zgeoff/nixie/commit/79b7cd17c226e91a6ee266dcb9eae3ad809d9ae8))
* **spikes:** run the pinned core and message input cases ([#28](https://github.com/zgeoff/nixie/issues/28)) ([ef9f53c](https://github.com/zgeoff/nixie/commit/ef9f53c238a1ab07078597605a2465bf217bab7e))
* **spikes:** test a personal google oauth client ([#11](https://github.com/zgeoff/nixie/issues/11)) ([aec4966](https://github.com/zgeoff/nixie/commit/aec4966060f08a142f896452db6eec81b0398e89))
* **spikes:** time a worker that runs inside its own imp ([#16](https://github.com/zgeoff/nixie/issues/16)) ([62dc1ee](https://github.com/zgeoff/nixie/commit/62dc1ee4d79f97f4d1f930f285c67fa25183ad4f))
* **tasks:** run tasks and actions on one lease claim path ([#52](https://github.com/zgeoff/nixie/issues/52)) ([f88e996](https://github.com/zgeoff/nixie/commit/f88e996e74bce53d12ddd58084b91a10f5f8c934))
* **tools:** add the per-run tool endpoint and the decision point ([#51](https://github.com/zgeoff/nixie/issues/51)) ([e6f82ef](https://github.com/zgeoff/nixie/commit/e6f82ef362af02a39687ca192b1595f10aa4501c))
* **web:** add the start web client with session forwarding ([#46](https://github.com/zgeoff/nixie/issues/46)) ([6f37d8e](https://github.com/zgeoff/nixie/commit/6f37d8e5d12e6ebb530a44cb54c0034485c14122))


### Bug Fixes

* **geo-327:** give the fetch sandbox a disk that imp can start ([#67](https://github.com/zgeoff/nixie/issues/67)) ([cb5e769](https://github.com/zgeoff/nixie/commit/cb5e7699ea11b164feee6bd0d75616672aa0288d))
* **geo-327:** probe impd by address and a private address on port 80 ([#68](https://github.com/zgeoff/nixie/issues/68)) ([b04c778](https://github.com/zgeoff/nixie/commit/b04c778ef68ce0efd7e97e20e890dcc4fac66c54))
* **model-eval:** give non-anthropic runs an empty home ([#62](https://github.com/zgeoff/nixie/issues/62)) ([c1002a8](https://github.com/zgeoff/nixie/commit/c1002a86cb10bd1e573609b82eefc83a82f7e15d))
* **sandbox-imp:** give each isolation probe test time for its probes ([#61](https://github.com/zgeoff/nixie/issues/61)) ([f83a11b](https://github.com/zgeoff/nixie/commit/f83a11bc2af866b42824248ed25a6ed37d940a03))
* **sandbox-imp:** make the isolation tests run and clean up on imp ([#54](https://github.com/zgeoff/nixie/issues/54)) ([dec682b](https://github.com/zgeoff/nixie/commit/dec682ba35d6367c16cd24156eedbfc88e4441ec))
