# Node-RED on unkernel

[日本語版](README-ja.md)

[Open the demo](https://utaani.github.io/unkernel-node-red/)

<img alt="Node-RED editor running in the browser" src="ss-en.png?raw=true" />

This demo uses [unkernel](https://github.com/pithings/unkernel) to run [Node-RED](https://github.com/node-red/node-red) inside your browser. GitHub Pages serves the files, and the demo opens an empty Node-RED editor. You can try Node-RED without setting up a server.

## Try it out

1. Open the demo in a browser that supports WebAssembly JSPI. We tested the demo in Chromium 156. Desktop Chrome and Edge support JSPI from version 137, Firefox from version 153, and Safari from version 27. The demo requires JSPI to start. [JSPI browser support](https://web-platform-dx.github.io/web-features-explorer/features/wasm-jspi/)
2. Once startup finishes, the Node-RED flow editor appears. The initial download is about 67.6 MiB. In testing, startup took about one to two minutes.
3. Connect an Inject node to a Debug node, deploy the flow, and click the Inject button. A message appears in the Debug sidebar.

Your changes are saved in the session running in that tab. Reloading the entire demo page starts a fresh session. To keep your flows, export them as JSON from the Node-RED menu. To save installed nodes and settings as well, choose **Actions → Node-RED Backup & Restore → Backup**.

## Fast startup

On the first launch, the app saves a running, empty Node-RED environment in your browser. When you reopen the page in the same browser profile, it automatically starts from that saved initial state. If no compatible initial state is available, the app creates a new one.

Fast startup also works with `?tailnet=<device-name>` when no Wisp relay is configured. Each device name has its own saved initial state, so you can start different devices in separate windows at the same time. With `?wisp=`, the app starts normally.

Use `?fresh=1` to start without the saved initial state, or `?fresh=all` to also fetch the runtime images again. See **Actions → Help** for example URLs.

The startup status shows memory saving, disk saving, and a startup check. Keep the tab open until the initial state has been saved. With `fresh=all`, configurations eligible for fast startup rebuild their saved initial state. If startup fails, the demo downloads fresh runtime files and tries again. For configurations eligible for fast startup, it rebuilds and verifies the initial state during recovery. Open the same URL again to use the rebuilt state.

Fast startup saves the initial state of the unkernel virtual machine with an empty Node-RED instance running. To keep your Node-RED flows, settings, and installed nodes, use **Actions → Node-RED Backup & Restore… → Backup**, described below.

## How it works

- The demo starts [unkernel `v0.3.0-261211-8c60aa6`](https://github.com/pithings/unkernel/releases/tag/v0.3.0-261211-8c60aa6) in a Web Worker and mounts `alpine-8c60aa6.erofs` as the Alpine root filesystem. It loads Node-RED 5.0.10 and Node.js 24.22.3 from a compressed ext4 image.
- The parent page keeps the guest's Web Worker running and opens the Node-RED editor in an iframe with its own URL. The editor loads JavaScript, CSS, and the flow API relative to that URL.
- The service worker forwards HTTP requests under `editor/<session-id>/` to the tab that started the guest. The parent page then uses unkernel's `vm.fetch()` to send them to Node-RED in the guest. The editor receives live notifications from the guest's WebSocket through HTTP polling.
- **Actions → Reload editor** reloads the iframe. The guest keeps running, so deployed flows and installed nodes remain available. Deploy or export any pending edits first.
- The repository root contains the static site files. To try the demo locally, run `python3 -m http.server 18883 --bind 127.0.0.1` from the checkout and open `http://127.0.0.1:18883/`. GitHub Pages serves the demo over HTTPS.

## Toolbar above the editor

Open **Actions ▾** at the upper left of the toolbar. Under **unkernel**, you can open the terminal, choose **Save guest to file…** or **Restore guest from file…**, or open Tailscale settings. Under **Node-RED**, you can open the dashboard or a node page, reload the editor, or back up and restore the Node-RED environment. The toolbar shows the unkernel and Node-RED versions and the Wisp status.

![Actions menu showing Save guest to file and Restore guest from file under unkernel](actions-menu-guest-en.png)

### Terminal

Choose **Actions → Terminal** to open a shell below the editor. Drag the handle at the top of the panel to resize it. Choose **Open in new window** to open a second shell in the same guest. If that window is already open, the button focuses it.

### Tailscale

Choose **Actions → Tailscale settings…** to connect the browser guest to your tailnet. Enter a device name and click **Connect and restart**. After the restart, reopen **Actions → Tailscale settings…** and use the sign-in link if this is your first connection. Once connected, the dialog shows the guest's IP addresses and DNS name.

The browser saves the device registration. To reuse it, choose the same device name in the same browser profile. Use a different device name for each tab you want to connect at the same time.

Traffic within the tailnet works without a Wisp relay. Select an available exit node to route the guest's internet traffic through it. Changing the exit node takes effect without a restart. Click **Check npm via Exit Node** to verify access to the npm registry for installing nodes from the palette.

Before clicking **Connect and restart** or **Disconnect and restart**, back up any flows and installed nodes you want to keep.

#### Open the editor from another device on your tailnet

Once connected to Tailscale, you can open the Node-RED flow editor from another device on the same tailnet using the guest's Tailscale IP address.

1. In the browser running Node-RED, open **Actions → Tailscale settings…** and select **Enable direct editor access**.
2. On the other device, open the displayed URL, `http://<guest Tailscale IP>:1880/`.
3. When prompted, enter `editor` as the username and the password shown in Tailscale settings.

<img alt="Tailscale settings after direct editor access is enabled" src="tailnet-editor-en.png?raw=true" />

Direct access is off by default. Select **Disable direct editor access** when you are done. A new password is generated each time you enable access. Disabling access or restarting the guest invalidates it.

### Open Dashboard

After installing [FlowFuse Dashboard](https://dashboard.flowfuse.com/) and deploying a dashboard, choose **Actions → Open Dashboard** to open the dashboard in a new tab.

### Open Node Page…

Choose **Actions → Open Node Page…** and enter the path configured in the node to open its page from the current guest in a new tab. See [Open a page served by a node](#open-a-page-served-by-a-node) for steps and path examples.

### Reload editor

Reloading the entire page starts a fresh guest and resets flows and installed custom nodes. If the flow editor stops responding, click **Reload editor** to reload its frame while keeping the guest running.

### Backup and Restore

Open **Actions → Node-RED Backup & Restore…**, then click **Backup** to save the guest's `/data/user` directory to your computer as a `tar.gz` archive. This saves your deployed flows and installed custom nodes. Creating the archive can take a while. Wait for the **Backup saved** message or, in browsers that download the file directly, for the download to finish.

To continue from a backup, open the same dialog, click **Restore**, and select the archive you saved. The guest starts again in the same tab with the restored files. Startup may take a little while.

### Save and restore a guest from a file

Save the Alpine image, its matching unkernel runtime, and the guest’s writable disk together in a `.ukguest` file. Restoring the file boots the guest with its saved configuration and brings back deployed flows, installed nodes, and files written to disk. Running processes and undeployed editor changes are outside the scope of the archive.

1. Deploy your flows and choose **Actions → Save guest to file…**. The guest stops during export.
2. Choose **Actions → Restore guest from file…**, select the `.ukguest` file, and review its timestamp, CPU count, and network settings. To go straight to restore, open the demo with `?guestRestore=1` to skip booting an empty guest.

   ![Review saved guest dialog showing the CPU count and network settings](guest-archive-review-en.png)

3. Adjust the Wisp relay URL or Tailscale device name if needed, then choose **Restore this guest**. Tailscale device registration stays in the browser and can be reused in the same browser profile on the same site.

Restore runs in your browser. The archive is never uploaded.

### Startup options

Open the published page as usual to start with the default settings. To change a setting, add a startup option to the page URL. For example, open [`https://utaani.github.io/unkernel-node-red/?cpus=2`](https://utaani.github.io/unkernel-node-red/?cpus=2) to request two CPUs. Start the first option with `?` and separate additional options with `&`, as in `?cpus=2&fresh=1`.

- `?wisp=<URL>` sets the Wisp relay for outbound connections.
- `?tailnet=<device-name>` selects the Tailscale device name for this tab.
- `?fresh=1` starts with an empty guest. `?fresh=all` also fetches the kernel and runtime images again.
- `?cpus=2` requests two guest CPUs in a supported browser environment. An extra CPU lets the guest run tasks in parallel, which can speed up startup or node installation and improve responsiveness when using the terminal while flows are running. The default is one CPU. The toolbar shows the actual CPU count.

See **Actions → Help…** for more details and example URLs you can copy, even while Node-RED starts.

### Upload files to the guest

Open **Actions → Terminal → Open in new window**, then drop files into that window. Each file can be up to 16 MiB. The demo saves each file under `~/Downloads/drop.YYYYMMDDhhmmss/` in the guest, using UTC for the timestamp and adding a suffix if the folder name is already in use.

The terminal window shows the full save path. You can use that absolute path in a Node-RED **File in** node. Dropped files are stored outside `/data/user` and are excluded from Node-RED backups.

## Connect the guest to the internet through a Wisp relay

The demo starts offline by default. Set `?wisp=` in the demo URL to connect the guest to external services through a Wisp relay. For example, you can call an external API with an HTTP Request node or install nodes from the npm registry using **Manage palette**. The relay's configuration determines which destinations the guest can reach. [Wisp protocol and relay implementations](https://github.com/MercuryWorkshop/wisp-protocol)

### 1. Start a Wisp relay on the host OS running your browser

On the host running your browser, open a terminal with Node.js and npm available. In Windows PowerShell, run the following command to start the Wisp relay. On macOS or Linux, use `npx` in place of `npx.cmd`. [wisp-js documentation](https://github.com/MercuryWorkshop/wisp-js#server-cli)

```powershell
npx.cmd --yes --package=@mercuryworkshop/wisp-js@0.5.3 wisp-js-server --host 127.0.0.1 --port 18887
```

### 2. Open the demo with the relay URL

Leave the relay running and open this URL in a browser on the same host.

<https://utaani.github.io/unkernel-node-red/?wisp=ws%3A%2F%2F127.0.0.1%3A18887%2F>

This URL passes the percent-encoded relay address `ws://127.0.0.1:18887/` in the `wisp` query parameter. If you change the port or address, update the parameter accordingly. Use `ws://` for loopback addresses and `wss://` for relays on another host.

To test the connection, wire an Inject node to an HTTP Request node and then to a Debug node. Set the HTTP Request node to the HTTPS URL of an external service, deploy the flow, and click Inject. Check the response in the Debug sidebar. To stop the relay, press `Ctrl+C` in the terminal where it is running.

To reduce npm download timeouts observed over Wisp, the demo lowers npm's concurrent connection limit from 15 to 4 per origin in sessions that use Wisp.

## Custom nodes and settings

- **With Wisp**, use **Manage palette** to search for and install npm packages.
- **Without Wisp**, use **Manage palette** to upload an npm package as a `.tgz` file. If it has dependencies, bundle them or install them first, starting with the packages they depend on.

Installed nodes are lost when you reload the entire demo page.

The bundled [settings.js](settings.js) disables welcome tours, telemetry, and update notifications. Changing these settings requires rebuilding the guest image.

## Try an HTTP In node

Configure an HTTP In node for `GET /test`, wire it through a Template node or similar to set the response body, then wire it to an HTTP Response node and deploy.

Inside the guest, `http://localhost:1880/api/test` points to Node-RED. In the same browser, request `api/test` relative to the editor's URL to reach the HTTP In node through the service worker. After deploying, run this in the browser's developer console on the top-level demo page.

```js
const editor = document.querySelector('iframe');
const response = await fetch(new URL('api/test', editor.src));
console.log(response.status, await response.text());
```

A request to `/api/test` directly under the GitHub Pages project URL goes to the static host. To call the endpoint as a webhook from another device or an external service, run the flow in an environment that accepts incoming requests.

## Try a dashboard

1. Start the demo with Wisp and use **Manage palette** to install `@flowfuse/node-red-dashboard` (FlowFuse Dashboard 2).
2. Wire an Inject node to a Dashboard `text` node. Assign the widget to a page and group, and set the dashboard base path to `/dashboard`. Enable **Allow App Installation** in the dashboard settings before deploying.
3. Choose **Actions → Open Dashboard** to open the dashboard from the same guest in a new tab. Keep the demo tab open and click Inject to see the dashboard update.

![Dashboard 2 settings with Allow App Installation enabled](dashboard-config.png)

With this setting off, FlowFuse Dashboard 2 v1.37.0 unregisters service workers on the same origin. This can leave the editor showing a 404 after you close the dashboard tab. In testing on Windows, enabling the setting prevented the 404. If the editor already shows a 404, choose **Actions → Reload editor** to reconnect to the current guest session.

In a Windows test using the Node.js Wisp relay, FlowFuse Dashboard 2 appeared in the palette about 5 minutes and 10 seconds after a single click on **Install**. Installation time may vary with network and relay conditions and the CPU and memory available to the unkernel guest in the browser.

In this demo, **Manage palette** waits up to two minutes for the installation request to return. npm may keep running inside the guest after the request times out. Click **Install** once and wait for the result in the event log or the palette before trying again.

**Actions → Open Dashboard** opens `editor/<session-id>/api/dashboard/` for the current session. If you use a different base path, enter it in **Actions → Open Node Page…**. The **Open Dashboard** button in the Dashboard 2 sidebar opens a URL without the session ID, which returns a GitHub Pages 404 in this demo.

<img width="1282" height="929" alt="Node-RED editor and FlowFuse Dashboard displayed side by side" src="dashboard-sample.png?raw=true" />

The screenshot shows the Node-RED editor and dashboard side by side using Microsoft Edge’s split screen feature.

## Open a page served by a node

Use the Actions menu to open pages served at their own paths by nodes such as Worldmap.

1. Add the node to a flow, configure its page path, and deploy the flow.
2. Choose **Actions → Open Node Page…**.
3. Enter the path configured in the node. The default for Worldmap is `/worldmap/`. If you set the path to `/custom/maps`, enter `/custom/maps/`.

The page opens in a new tab connected to the current guest. Keep the tab that started Node-RED open while using the page. Worldmap marker updates work over SockJS HTTP streaming. Nodes that require a native WebSocket connection need additional support.

## Current limitations on GitHub Pages

- **Public HTTP In endpoints and dashboard URLs.** GitHub Pages serves static files. The guest handling these requests runs in the browser session that launched the demo. Wisp provides outbound connections from the guest.
- **Guest internet access without Wisp.** Calling external APIs and installing nodes from the npm registry require a configured Wisp relay.

## Warranty

This demo is provided without warranty and is hosted within the [GitHub Pages usage limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits).

## Licenses

Code written for this demo is available under the [MIT License](LICENSE). Bundled third-party software is subject to its own licenses.

| Distributed file | License and upstream information |
| --- | --- |
| unkernel JavaScript SDK in `sdk-v0261211/` | MIT. [unkernel MIT license](https://github.com/pithings/unkernel/blob/8c60aa6/LICENSE-MIT) |
| `sdk-v0261211/unkernel.wasm` | Includes the GPL-2.0-only Linux kernel and BusyBox in the initial filesystem. [unkernel licensing information](https://github.com/pithings/unkernel/blob/8c60aa6/THIRD-PARTY.md) |
| `sdk-v0261211/virgl.mjs`, `virgl.wasm`, and `kwvk-naga.wasm` | unkernel's GL renderer and Vulkan shader translator. Upstream lists these modules as GPL-2.0-or-later. [unkernel licensing information](https://github.com/pithings/unkernel/blob/8c60aa6/THIRD-PARTY.md) |
| `alpine-8c60aa6.erofs` | Alpine Linux userspace for AArch64. Includes GPL-2.0-only packages such as BusyBox, `apk-tools`, `libapk`, and `scanelf`. [Upstream release used](https://github.com/pithings/unkernel/releases/tag/v0.3.0-261211-8c60aa6) |
| `node-red.kwsparse.gz` | Includes [Node-RED (Apache-2.0)](https://github.com/node-red/node-red/blob/main/LICENSE), [Node.js and bundled components](https://github.com/nodejs/node/blob/v24.22.3/LICENSE), Alpine libraries, and npm dependencies. The bundled `libapk.so.3.0.0` is GPL-2.0-only. |
| xterm.js and its fit addon in `terminal/` | MIT. [xterm.js license](terminal/LICENSE-xterm) · [Fit addon license](terminal/LICENSE-addon-fit) |

The table lists the main bundled components. Third-party license texts, copyright notices, NOTICE files, and how to provide corresponding source for the distributed GPL-covered binaries are under review.
