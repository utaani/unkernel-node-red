# Changelog

Changes to the public browser demo, grouped by commit date.

## 2026-12-25

- Add an Actions menu with local Wisp relay commands for Windows, Linux, and macOS, plus a downloadable Windows launcher. ([19bdf25](https://github.com/utaani/unkernel-node-red/commit/19bdf25c7baa5491cecbaf8b43bfd53e2215c7e0))

## 2026-12-18

- Add explicit browser-local guest snapshots with startup URLs, management and startup details. Keep working files when restarting to change network settings. Regular startup reuses the browser HTTP cache. ([fdda988](https://github.com/utaani/unkernel-node-red/commit/fdda988074282b45797b12c6732a875d4e6bab76))
- Rebuild and verify the saved initial state for fast startup when startup recovers after downloading fresh runtime files. ([78f9cf6](https://github.com/utaani/unkernel-node-red/commit/78f9cf6cc8e7e31b76bdc95915e3b71a6f681260))

## 2026-12-11

- Update the unkernel SDK and Alpine image to `v0.3.0-261211-8c60aa6` for the upstream HTTP disk cache, worker, and SMP improvements, while retaining support for approved guest archives from earlier releases. ([f5d6814](https://github.com/utaani/unkernel-node-red/commit/f5d68149e75f0730dd84d76046a392ef810d66a3))

## 2026-12-09

- Update the unkernel SDK and Alpine image to `v0.3.0-261208-e33fa0c`, rebuild fast-start states for the new version, and keep approved guest archives from earlier versions restorable. ([0b14e77](https://github.com/utaani/unkernel-node-red/commit/0b14e77e54202492790c03d1a9bb6df9617a186f))
- Document the guest save and restore commands in both Actions menu guides and link directly to the localized menu screenshots. ([b1b919b](https://github.com/utaani/unkernel-node-red/commit/b1b919be3e270fbcb2357d2e512dd49b5c51218c))
- Add portable guest archives with local browser restoration, saved CPU and network settings, and illustrated English and Japanese instructions. ([40cb452](https://github.com/utaani/unkernel-node-red/commit/40cb452cecf83e06964cb58d40bf9be88f2cbde2))

## 2026-12-08

- Retry failed startups once with fresh runtime files, show saving progress, and rebuild eligible fast-start states with `fresh=all`. ([452de19](https://github.com/utaani/unkernel-node-red/commit/452de19713fccd714e599da55d6fb95dce6adc03))
- Refreshed the English and Japanese Actions menu screenshots to show **Open Node Page…**. ([b7fa90d](https://github.com/utaani/unkernel-node-red/commit/b7fa90d3676c7a5e9f9f011263614b5f5cdbce5a))
- Added **Open Node Page…** to the Actions menu for custom node paths, with HTTP streaming support for Worldmap and bilingual usage instructions. ([0f2d487](https://github.com/utaani/unkernel-node-red/commit/0f2d48742b4b6d241a7c64fb0ec2bdd387c7f14a))
- Added complete URL examples and explained how to combine startup options in both READMEs. ([7d88727](https://github.com/utaani/unkernel-node-red/commit/7d88727b41d66d413d40897fd754e771c383405a))
- Updated to unkernel `v0.3.0-261207-8a09fc1` and added `cpus=1|2`, actual CPU reporting, separate fast-start states, and a bilingual startup options guide. ([385d4d1](https://github.com/utaani/unkernel-node-red/commit/385d4d1a3bf02e452abad5964a774897c6c621ce))

## 2026-12-04

- Documented direct editor access over Tailscale in both READMEs and included localized screenshots. ([9a7f78a](https://github.com/utaani/unkernel-node-red/commit/9a7f78a937733711c0acedc2950f1bd153a96e12))
- Added opt-in access to the Node-RED editor at the guest Tailscale IP, protected by a per-session password. ([4fb162d](https://github.com/utaani/unkernel-node-red/commit/4fb162da261c3f068d1d3ce8615a234438681d3b))

## 2026-12-03

- Moved the guest terminal into a resizable panel below the editor, added a separate terminal window, and moved drag-and-drop uploads into that window. ([53371d4](https://github.com/utaani/unkernel-node-red/commit/53371d488a44f65032586b0cfd002fe3d87583a8))
- Clarified that fast startup saves the initial virtual machine state and linked readers to the Node-RED backup instructions. ([3112ccb](https://github.com/utaani/unkernel-node-red/commit/3112ccb28061cef89fe203f21888703d511cf448))
- Documented automatic fast startup, Tailscale and Wisp behavior, and clean-start options in both READMEs. ([d18282e](https://github.com/utaani/unkernel-node-red/commit/d18282e5660419ee7fe44bd646e2ba3c314ff0b3))
- Updated the bundled SDK and Alpine image to unkernel `v0.3.0-261202-b033dc7`. Fast startup saves a new initial state for this release, including Tailscale device profiles. ([7d726ab](https://github.com/utaani/unkernel-node-red/commit/7d726ab559bf88b86ae7889001d7adafa225f8fb))

## 2026-12-02

- Enabled fast startup with Tailscale when no Wisp relay is configured. Each device name gets its own saved initial state, so different devices can resume concurrently. ([8c5405c](https://github.com/utaani/unkernel-node-red/commit/8c5405c378c57e32f2719d8ee1bb1ddf04c291d2))
- Added automatic fast startup from a browser-local initial snapshot, clean-start URL options in the bilingual Actions help, and updated the bundled Alpine runtime to unkernel `v0.3.0-261130-3ef745b`. ([cef39c1](https://github.com/utaani/unkernel-node-red/commit/cef39c158d9ee69083463084385aeca599e869fd))
- Grouped browser controls in an Actions menu with unkernel and Node-RED sections, added bilingual startup help for connection URLs, and updated both READMEs and screenshots. ([04dc135](https://github.com/utaani/unkernel-node-red/commit/04dc135ad127c58a1589c6530297d024a194861b))

## 2026-11-30

- Documented the Tailscale button, device registration, and Exit Node npm checks in both READMEs. ([ecf860a](https://github.com/utaani/unkernel-node-red/commit/ecf860ae80c3fb7762b8e8de5e795675a182f724))
- Updated the English and Japanese parent-window screenshots to show the Tailscale button. ([d902003](https://github.com/utaani/unkernel-node-red/commit/d902003001f587f70b100bb12bc7a910fdf099f9))
- Added Tailscale sign-in with per-device browser profiles, Exit Node selection and npm connectivity checks, plus a sample HTTP In flow for testing between tailnet peers. ([3cb70ff](https://github.com/utaani/unkernel-node-red/commit/3cb70ff8ae7db1c1995e4a4bb28d2210dcf53578))
- Refreshed the English and Japanese parent-window screenshots for the current toolbar. ([ae962a9](https://github.com/utaani/unkernel-node-red/commit/ae962a9c7bcba59b1c9ed9f6bb31b372d409f420))
- Updated the Alpine browser demo to unkernel `v0.3.0-261129-61519ce`. ([6bc3a03](https://github.com/utaani/unkernel-node-red/commit/6bc3a03d3ef981638adec84997437ac2fa624e72))

## 2026-11-29

- Documented the current unkernel release, version display, and drag-and-drop uploads in both READMEs. ([b10f073](https://github.com/utaani/unkernel-node-red/commit/b10f0731256b2b5c65c56d94a88c3e90ccdcf815))
- Displayed the unkernel and Node-RED versions in a single-row toolbar and added drag-and-drop uploads into timestamped guest folders outside the Node-RED backup. ([0799bdf](https://github.com/utaani/unkernel-node-red/commit/0799bdff2f7cf305067d67204574ff43f13a087f))
- Updated the Alpine browser demo to unkernel `v0.2.0-261128-df6d726`. ([f981ddd](https://github.com/utaani/unkernel-node-red/commit/f981ddd26f78f478a91f95e4391a2add5af622f0))
- Licensed demo code under MIT and documented GPL-covered bundled components in both READMEs. ([2e4b57b](https://github.com/utaani/unkernel-node-red/commit/2e4b57ba85fe459af9e7631d0e66eadd5c9400be))
- Updated the Alpine browser demo to unkernel `v0.2.0-261127-3b71fa5`. ([8b33c3a](https://github.com/utaani/unkernel-node-red/commit/8b33c3a686bb101fe2e6f26868f01b327ccd7280))

## 2026-11-28

- Added a browser confirmation before leaving a running guest and a header indicator for the Wisp relay configuration. ([bbb1052](https://github.com/utaani/unkernel-node-red/commit/bbb1052dbfe3902dc0b420a7f9536acac3082686))
- Clarified startup and notification settings in the English README and linked readers to backups for installed nodes and settings. ([12cda56](https://github.com/utaani/unkernel-node-red/commit/12cda562c5a74d47dcf9e89262ca7d09e287b1fc))
- Documented the parent window controls and added the English toolbar screenshot to the guide. ([3189206](https://github.com/utaani/unkernel-node-red/commit/318920678a4078149ac47b9644fe0c69c90b3b7d))
- Listed the MIT licenses for xterm.js and its fit addon in both READMEs. ([a2fedbe](https://github.com/utaani/unkernel-node-red/commit/a2fedbed56aed55de06f28f498c00a306aec9b34))
- Disabled the update notification consent dialog by default in new guests. ([622e005](https://github.com/utaani/unkernel-node-red/commit/622e00562031de7699be3b82dd2229d1884856e5))
- Added backup progress and result messages, with a timeout for compression and file writes. ([04581b5](https://github.com/utaani/unkernel-node-red/commit/04581b5b492963b0d3aaf910a627feadcc2192d9))
- Added local backups for Node-RED flows, settings, and installed nodes, with same-tab restore and a save dialog in supported browsers. ([d480f44](https://github.com/utaani/unkernel-node-red/commit/d480f4469155b74373383dc39c21f7ac59f4b193))

## 2026-11-27

- Added the dashboard screenshot and a caption about Microsoft Edge split screen to the English README. ([bc33e51](https://github.com/utaani/unkernel-node-red/commit/bc33e510e1b227c10228b6fae168fd8b5354604c))
- Documented the Dashboard 2 editor 404 workaround and added a shared screenshot of the setting. ([512a12b](https://github.com/utaani/unkernel-node-red/commit/512a12b8f644e732854624b45c03c3d7b6f3f86b))
- Made Reload editor re-register the service worker and reconnect the current session before reopening the editor. ([e015cc7](https://github.com/utaani/unkernel-node-red/commit/e015cc7bba82890cdc0bdf8c373df9b9c3f9f42d))
- Switched both README guides to the Node.js Wisp relay via npx and documented Dashboard 2 installation timing and the demo’s two-minute response limit. ([1420c12](https://github.com/utaani/unkernel-node-red/commit/1420c12ba118c46368f0a275bd0ed4a1d0385361))
- Updated the English and Japanese demo screenshots. ([8842aec](https://github.com/utaani/unkernel-node-red/commit/8842aeca761e14960178e3755a92163a56d18d48))
- Linked to the Wisp protocol specification and relay implementations from both READMEs. ([3dc8770](https://github.com/utaani/unkernel-node-red/commit/3dc8770bb90843212cf6a215956c0118714024b2))
- Reorganized the English and Japanese READMEs and documented browser requirements, the guest terminal, Wisp setup, custom nodes, HTTP In, and FlowFuse Dashboard. ([67d68c1](https://github.com/utaani/unkernel-node-red/commit/67d68c129d150f00b51658659aa2758f2826b5f7))
- Limited npm to four concurrent connections per origin in Wisp sessions to reduce package download timeouts when installing nodes from the palette. ([7223586](https://github.com/utaani/unkernel-node-red/commit/7223586c5c6ef2f0604e0fb55f9f10a322e48697))
- Added an **Open Dashboard** button that opens FlowFuse Dashboard for the current session in a new tab. The Dashboard package needs to be installed in that session. ([8e6b468](https://github.com/utaani/unkernel-node-red/commit/8e6b46884884e5d25fd91c77eed0be92f5e92ddb))
- Expanded the guest data disk from 224 MiB to 512 MiB to make room for additional packages and flows. ([531d990](https://github.com/utaani/unkernel-node-red/commit/531d99023e0b4ad494fc18f53b84cbc7619d7c69))
- Added a guest terminal and a button to reload the Node-RED editor while keeping the guest running. ([23ad1d2](https://github.com/utaani/unkernel-node-red/commit/23ad1d2df28c5fd43d6ca594c04de96e18895016))

## 2026-11-26

- Updated unkernel to `v0.2.0-261126-fd204d3`. ([eca9b33](https://github.com/utaani/unkernel-node-red/commit/eca9b3364ffa72deb92542ca76aca3c140444dd0))
- Localized the startup messages for Japanese and English. ([a6baf23](https://github.com/utaani/unkernel-node-red/commit/a6baf23797d9f1aaec337966d34768731559a476))

## 2026-11-20

- Upgraded the demo to AArch64 unkernel v0.2 and added the optional `?wisp=` parameter for guest network access through a Wisp relay. ([6a0f6d7](https://github.com/utaani/unkernel-node-red/commit/6a0f6d7f665bfa32f60526c7a0c2b2a666428520))

## 2026-11-19

- Enabled offline custom node uploads and added demo-specific Node-RED settings. ([29be110](https://github.com/utaani/unkernel-node-red/commit/29be1101ee45b337839359273a8af3f4ea329577))
- Published the initial browser demo. ([da9b1b5](https://github.com/utaani/unkernel-node-red/commit/da9b1b5c9253840b8697a3805077b3f6f0984159))
