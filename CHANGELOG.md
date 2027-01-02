# 📋 Changelog

## v1.16.2 — 2027-01-02

Fixed **Project Zomboid Soft Wipe** reporting success without deleting the world save when `PZ_SERVERNAME` contains spaces (e.g. `Pal Labs` → `Pal_Labs`).

### 🐛 Fixed

- **Project Zomboid save directory mapping (`backend/src/providers/ovhcloud/images/projectZomboid/wipe.ts`)** — mapped whitespace in `PZ_SERVERNAME` to underscores (`serverName.replace(/\s+/g, '_')`) to match the actual `Saves/Multiplayer/<name>` directory written by Project Zomboid (also keeping the raw name as a secondary cleanup target when it contains spaces).
- **Tests** — added unit tests in `backend/src/providers/ovhcloud/images/__tests__/projectZomboidWipe.test.ts`.

## v1.16.1 — 2027-01-02

Fixed **Soft Wipe** failing with `Named volume "data" is not directly accessible from the panel backend container.` on named-volume servers (including Project Zomboid and Rust).

### 🐛 Fixed

- **Named volume Soft Wipe (`backend/src/services/serverWipe.ts`, `backend/src/providers/ovhcloud/images/rust/wipe.ts`)** — updated `wipeServerDataPaths` to route named volume targets (`kind: 'volume'`) through `deleteNamedVolumePaths`, and updated `resolveRustSoftWipeTargets` to list via `listNamedVolumeDirectory`, keeping direct host-fs fast paths for bind mounts.

## v1.16.0 — 2027-01-02

Added **Minecraft (Pal Multi-Engine)** support (`ghcr.io/flaouve/pal-game-images-minecraft:1.0.0`) with multi-engine env validation and script-based plugin/Modrinth management routes.

### ✨ Added

- **Backend Pal Minecraft support (`backend/src/providers/ovhcloud/images/minecraft.ts`)** — recognizes `pal-minecraft` (`source: 'pal-game-images'`, Java 25, `serverType: 'paper'` compatibility) with strict env validation (`SERVER_TYPE`: `purpur|leaf|leaves|paper|folia|velocity|vanilla|custom`, `SERVER_MEMORY`, `SERVER_PORT`, `MINECRAFT_VERSION`, `SERVER_BUILD`, HTTP(S) `CUSTOM_JAR_URL`, and blocked loader/shell env vars).
- **Script-based plugin & Modrinth routes (`minecraft/palPlugins.ts`, `minecraft/routes.ts`)** — added `GET /pal-plugins`, `POST /pal-plugins/enable`, `POST /pal-plugins/disable`, and `POST /pal-plugins/modrinth/install` calling `/app/plugins-list.sh --json`, `/app/plugin-enable.sh`, `/app/plugin-disable.sh`, and `/app/modrinth-install.sh` as `gameserver` with strict input validation and existing `PERMISSIONS.minecraft.addons` checks.
- **Frontend catalog & picker (`ovhcloudCatalog.ts`, `providerBranding.ts`, `GameVersionModal.tsx`)** — added `pal-minecraft` with Pal branding and a **Pal Multi-Engine** option in the Minecraft edition picker.
- **Tests** — added `backend/src/providers/ovhcloud/images/__tests__/palMinecraft.test.ts` and updated `providerBranding.test.ts` and `ovhcloudCatalog.test.ts`.

## v1.15.0 — 2027-01-01

Added a user-selectable **Console layout** preference (**Bottom panel** / **Mini modal**) in the bottom-left 3-dot user menu.

### ✨ Added

- **Console layout switcher (`frontend/utils/palTheme.ts`, `frontend/contexts/ThemeContext.tsx`, `frontend/components/Sidebar.tsx`)** — added `ConsoleLayoutMode` (`panel` | `modal`), persisted in `localStorage` (`consoleLayout`), selectable right beneath `Theme` in the sidebar user menu.
- **Centered mini floating console modal (`frontend/components/ServerConsoleTabs.tsx`, `frontend/App.tsx`, `frontend/components/app/AppShell.tsx`)** — in `Mini modal` mode, the bottom console drawer disappears to reclaim full viewport height and clicking `Log/Console` opens a portaled, rounded-3xl centered console dialog (`w-[min(92vw,760px)] h-[min(78dvh,560px)] max-h-[calc(100dvh-1.5rem)]`) with only essential controls: server name + status dot, per-tab `Date/Time` toggle, `Copy`, `Clear`, and `Close` (`X`, backdrop click, or `Esc`).

### 🐛 Fixed

- **Window-resize safety (`frontend/components/ServerConsoleTabs.tsx`)** — added a `window` `resize` listener to re-clamp the docked bottom console height to the current viewport, locked body scroll in modal/fullscreen mode, and used `dvh`/`min-h-0` flexbox sizing so resizing the window never clips the header or command bar.

## v1.14.20 — 2027-01-01

Made the console **Date/Time** toggle independent per open console tab.

### ✨ Improved

- **Per-tab console Date/Time toggle (`frontend/components/ServerConsoleTabs.tsx`)** — replaced the single global `showTimestamps` boolean with a `showTimestampsByTab` map keyed by `activeTab` (`cli-console` or each open server ID) so enabling timestamps on one server does not affect others, including copy-to-clipboard output. Closed tabs are pruned automatically when `openTabs` changes.

## v1.14.19 — 2027-01-01

Fixed checked toggle switches turning bright Pal green on hover in the **Catppuccin** theme and bound the remaining hardcoded `--gp-primary-*` theme variables to active `--pal-*` tokens.

### 🐛 Fixed

- **Dynamic toggle switch & accent hover colors (`frontend/src/ui/theme/ods-dark.css`, `frontend/styles/globals.css`)** — replaced hardcoded Pal green hex values on `--gp-primary-400`/`500`/`600`/`700`, `--gp-tab-active-text`, toggle checked-hover variables, `--gp-ods-accent-secondary`, and the light-mode `.gp-btn-console` button with dynamic `var(--pal-*)` tokens so hover states follow the active theme (Pal / Catppuccin).

## v1.14.18 — 2027-01-01

Fixed **Project Zomboid** Mods and Settings tabs failing with `Named volume "data" is not directly accessible from the panel backend container.` on named-volume servers.

### 🐛 Fixed

- **Project Zomboid named volume support (`backend/src/providers/ovhcloud/images/projectZomboid/mods.ts`, `settings.ts`)** — updated `readSidecar`, `writeSidecar`, `readConfigFile`, and `writeConfigFile` to route named volume targets (`kind: 'volume'`) through the existing socket-streamed `volumeFileOps` helpers (`readNamedVolumeFile`, `writeNamedVolumeFile`, `copyHostFileIntoNamedVolume`) while keeping the direct host-fs fast path for bind mounts.

## v1.14.17 — 2026-12-30

Fixed runtime `TypeError: can't access property "client", this is undefined` in the File Manager introduced in `v1.14.16`.

### 🐛 Fixed

- **Bound `apiClient` method calls (`frontend/components/serverSettings/useFileManagerState.ts`, `frontend/components/serverSettings/fileManagerHandlers.ts`)** — wrapped `apiClient.listServerFiles` and `apiClient.readServerFile` in arrow functions instead of passing unbound class method references to `createFileListLoader` / `createFileReadController`.

### 🧪 Testing

- Added regression tests in `frontend/utils/__tests__/fileManagerRequests.test.ts` verifying `this.client` binding with a class instance and checking that `useFileManagerState.ts` and `fileManagerHandlers.ts` never pass unbound `apiClient.<method>` references.

## v1.14.16 — 2026-12-30

Fixed severe lag when browsing named-volume servers in the File Manager and eliminated stale-request race conditions and double-fetches in the frontend File Manager.

### ⚡ Performance

- **Named-volume live container fast path (`backend/src/services/volumeFileListing.ts`, `backend/src/services/volumeFileOps.ts`, `backend/src/services/fileExplorer.ts`, `backend/src/routes/serverFile.ts`)** — directory listing and inline file reads now execute directly inside the running server container via `execInContainer` instead of spawning and destroying a one-shot container on every click, with automatic fallback to `runOneShot` when the container is stopped or exec fails/returns an unexpected exit code.
- **File Manager rendering & root switching (`frontend/components/serverSettings/FileManagerTab.tsx`, `frontend/components/serverSettings/useFileManagerState.ts`)** — memoized visible entries with `useMemo`, switched row keys from `index` to `file.name`, and made root switching update `currentRoot` and `currentPath` atomically to eliminate wasted `(newRoot, oldPath)` double-fetches.

### 🐛 Fixed & Security

- **Ancestor symlink containment check (`backend/src/services/volumeFileListing.ts`, `backend/src/services/volumeFileOps.ts`)** — passed the mount root as an explicit argv parameter and walked every ancestor directory up to the root checking `[ -L "$cur" ] && exit 21` and root prefix containment before listing/reading files, blocking symlink-directory traversal inside live running containers.
- **Stale-request race conditions (`frontend/utils/fileManagerRequests.ts`, `frontend/components/serverSettings/useFileManagerState.ts`, `frontend/components/serverSettings/fileManagerHandlers.ts`)** — added sequence request guards for directory listing, root discovery, and inline file reads so slow earlier responses/errors never overwrite newer views or clear loading spinners prematurely; invalidated pending reads on modal close, server/root/path change (including Home/breadcrumb), editor close, symlink clicks, and >2 MB rejections.

### 🧪 Testing

- Added 13 backend unit tests in `volumeFileListing.test.ts` and `volumeFileOps.test.ts` covering the `execInContainer` fast path, fallback conditions, domain exit codes, and ancestor symlink checks.
- Added 14 frontend unit tests in `frontend/utils/__tests__/fileManagerRequests.test.ts` covering request guards, list/read race conditions, invalidation, 413 handling, and root switch paths.

## v1.14.15 — 2026-12-30

Fixed the in-panel **Update / Upgrade** button failing with `HTTP 404 manifest unknown` when pulling `ovhcom/gamepanel-updater:<fork-version>`.

### 🐛 Fixed

- **Pinned updater image tag (`backend/src/utils/images.ts`, `deploy/install.sh`, `deploy/update.sh`)** — pinned the default updater image to `docker.io/ovhcom/gamepanel-updater:1.6.0` (the latest published upstream tag on Docker Hub) instead of coupling it to the fork's `package.json` version (`1.14.x`). Both shell scripts honor `GP_UPDATER_IMAGE` overrides.
- **Updater container project label (`backend/src/services/panelUpdates.ts`)** — stamped `MANAGED_LABEL` and `PROJECT_LABEL` (`config.composeProjectName`) on updater containers to match `v1.14.14` multi-instance isolation.

### 🧪 Testing

- Added `backend/src/utils/__tests__/images.test.ts` and a deploy script check in `deploy/tests/compose-validation.test.mjs`.

## v1.14.14 — 2026-12-30

Fixed all issues discovered during live rootless Podman E2E testing (`BUG-01` through `BUG-09`), added multi-instance project scoping, streamed named-volume full-image snapshots via `outputArchive`, and expanded regression unit test coverage.

### 🐛 Fixed

- **Multi-instance container/network/volume isolation (`BUG-01`)** — added shared `gamepanel.project` label scoping helpers (`backend/src/utils/docker/labels.ts`) and enforced `COMPOSE_PROJECT_NAME` matching across container creation, `runOneShotContainer`, `removeManagedContainersForServer`, `listPublishedHostPorts`, `attachServerContainers`, `ensureGamesNetwork`, `listManagedVolumesForServer`, `storage.ts`, and `dockerEvents.ts`. Core scoping labels are now applied after user-supplied `spec.labels` to prevent accidental overrides.
- **Podman short-name build failure (`BUG-02`)** — switched default base images in `backend/Dockerfile` and `frontend/Dockerfile` to FQDN `docker.io/library/node:24-alpine3.24` and `docker.io/nginxinc/nginx-unprivileged:1.31-alpine3.24`.
- **OVHcloud catalog image tag drift (`BUG-03`)** — pinned `OVHCLOUD_IMAGE_VERSION = '1.6.0'` and switched registry to `docker.io/ovhcom` in `frontend/utils/ovhcloudCatalog.ts` instead of coupling upstream image tags to the fork's `package.json` version.
- **Silent drop of malformed `ports` payloads (`BUG-04`)** — updated `buildAndValidateOpenPortMappings` (`backend/src/utils/ports.ts`) to reject arrays, primitives, and unexpected keys instead of silently returning empty `{ tcp: [], udp: [] }`.
- **Named-volume full-image snapshots on rootless Podman (`BUG-05`)** — replaced the `/out` host bind mount in `backend/src/services/fullImageSnapshots.ts` with `runOneShotContainer` `outputArchive` streaming (`consumeSnapshotArchiveStream`) with automatic partial-file cleanup on error.
- **SCP:SL backup mount key mismatch (`BUG-06`)** — added `hasScpSlBackupsMount` (`backend/src/providers/ovhcloud/images/scpSl.ts`) so `/backups` mounts are accepted with either singular `backup` or plural `backups` keys.
- **Misleading `501` error on backup settings (`BUG-07`)** — marked `getLinuxGsmMetadata` (`backend/src/providers/serverMetadata.ts`) `501` error with `publicMessage: true` so API callers see `"Feature is only available for LinuxGSM servers"`.
- **Benign Podman `404`/`409` log noise (`BUG-08` & `BUG-09`)** — ignored expected stopped/removed container errors in `serverMetricsPoller.ts` and `dockerEvents.ts` via `isContainerNotFoundOrStoppedError`.

### 🧪 Testing

- Added unit tests for `labels.ts`, `dockerEvents.ts` project scoping, `volumes.ts` project scoping & empty project guard, `ovhcloudCatalog.ts` FQDN & pinned tag, `ports.ts` strict payload validation, `scpSl.ts` backup mount matching, `fullImageSnapshots.ts` `consumeSnapshotArchiveStream` (happy path, missing entry, stream failure cleanup), `volumeFileOps.ts` UTF-8 write→read roundtrip, `zip.ts` nested UTF-8 extraction, and `terminalWs.ts` auth/session guards.
- Verified live on isolated rootless Podman `6.2.1` (SELinux enforcing): foreign container isolation, zero-override frontend build, malformed port rejection (`400`), named-volume write→read, `.zip` upload/extract/read, raw container terminal WebSocket I/O, SCP:SL native backup (`200`), and named-volume full-image snapshot (`200`).

> **Upgrade note:** Because resources are now scoped by `gamepanel.project`, pre-`v1.14.14` containers/volumes without a `gamepanel.project` label will not match project-scoped `attachServerContainers`, `removeManagedContainersForServer`, `listManagedVolumesForServer`, or `dockerEvents` lookups.

## v1.14.13 — 2026-12-29

Reset SELinux MCS context to shared `system_u:object_r:container_file_t:s0` after copying files/archives into named volumes so Podman `putArchive` + `cp -a` can never leave private `:s0:c1022,c1023` labels behind.

### 🐛 Fixed

- **SELinux label normalization (`backend/src/services/volumeFileOps.ts`)** — added best-effort `chcon system_u:object_r:container_file_t:s0` (when `chcon` is installed) after `cp` in both `COPY_HOST_FILE_INTO_VOLUME_SCRIPT` and `COPY_HOST_DIR_INTO_VOLUME_SCRIPT`, preventing game containers from getting `Access denied` on newly extracted/uploaded files and folders.

## v1.14.12 — 2026-12-29

Fixed table row hover highlight to follow the active theme family color with rounded edges.

### 🐛 Fixed

- **Theme-aware rounded table hover (`ods-dark.css`, `ods-light.css`, `globals.css`)** — replaced hardcoded Pal green table hover tints (`rgba(99, 207, 47, 0.07)` / `rgba(77, 168, 32, 0.06)`) and badge border tint with dynamic `color-mix(in srgb, var(--pal-primary) ..., transparent)`, and added rounded (`1rem`) first/last cell corners on hover.

## v1.14.11 — 2026-12-29

Fixed SELinux MCS label lockout (`Permission denied` even as `root`) caused by one-shot maintenance/file containers accessing shared named volumes without `label=disable`.

### 🐛 Fixed

- **SELinux safety for one-shot containers (`backend/src/utils/docker/containers.ts`)** — applied `HostConfig.SecurityOpt: buildSocketSecurityOpts(selinuxEnabled)` (`['label=disable']` when SELinux is active) to `runOneShotContainer` so short-lived File Manager and snapshot containers never stamp a random MCS label (`s0:cXXX,cYYY`) onto files inside shared game server volumes.

## v1.14.10 — 2026-12-29

Fixed silent failure and destination folder permission/ownership corruption during **named volume** archive extraction and file mutations.

### 🐛 Fixed

- **`volumeFileOps.ts` mutation safety** — added `set -e` to all mutation shell scripts so failed `cp`/`mkdir`/`chown` commands return non-zero instead of silently reporting success, and replaced `cp -a /tmp/gp-in/. "$dest"` in `copyHostDirIntoNamedVolume` with per-entry copying (`cp -a -- "$entry" "$dest/"`) so the destination folder's own ownership and permissions are never overwritten.
- **Tests** — updated `volumeFileOps.test.ts` to assert `set -e` and safe per-entry directory copying.

## v1.14.9 — 2026-12-29

Fixed **named volume** File Manager `write`, `touch`, `upload`, `download`, and `extract` failing inside a containerized backend by replacing `/tmp` bind mounts with Docker/Podman native `putArchive` / `getArchive` streaming over the socket.

### 🐛 Fixed

- **Socket-native archive streaming (`backend/src/utils/docker/containers.ts`, `backend/src/services/volumeFileOps.ts`)** — added `inputArchives` (`putArchive` before `start`) and `outputArchive` (`getArchive` before `remove`) to `runOneShotContainer`, removed all `os.tmpdir()` bind mounts from `volumeFileOps.ts`, and streamed payloads directly using `tar-stream` (`/tmp/gp-in`, `/tmp/gp-out`). Now works identically on host, Docker, rootful Podman, and rootless Podman.
- **Tests** — updated `backend/src/services/__tests__/volumeFileOps.test.ts` to assert volume-only mounts and real `tar-stream` round-trip pack/extract (`235/235` backend tests passing).

## v1.14.8 — 2026-12-29

Completed full **named volume** compatibility for all remaining File Manager operations (**upload, chunked upload sessions, download, and archive extraction**) when the panel backend runs inside a container without direct host access to Docker/Podman volume mountpoints.

### 🐛 Fixed

- **Named volume transfers (`backend/src/services/volumeFileOps.ts`, `fileTransfers.ts`, `routes/download.ts`)** — added `copyHostFileIntoNamedVolume`, `statNamedVolumePath`, `copyNamedVolumeFileToHost`, `archiveNamedVolumeDirToHost`, and `copyHostDirIntoNamedVolume` (all isolated with `entrypoint: []`, `user: '0:0'`, `networkMode: 'none'`, positional `argv`, and temp-dir cleanup in `finally`).
- **Uploads, downloads & extraction** — `directUpload`, `createUploadSession`, `receiveUploadChunk`, `GET /download` (file or `.tar.gz` directory archive), and `startArchiveExtraction` (reusing existing safe `extractZipEntries`/`extractTarEntries` zip-slip, symlink, and cap guards) now work end-to-end on named volumes.
- **Tests** — expanded `backend/src/services/__tests__/volumeFileOps.test.ts` to cover all transfer helpers (`234/234` backend tests passing).

## v1.14.7 — 2026-12-29

Fixed **named volume** File Manager operations (`read`, `write`, `mkdir`, `touch`, `rename`, `delete`) when the panel backend runs inside a container without direct host access to Docker/Podman volume mountpoints.

### 🐛 Fixed

- **Named volume file operations (`backend/src/services/volumeFileOps.ts`, `fileExplorer.ts`, `routes/serverFile.ts`, `routes/serverFiles.ts`)** — added `getServerMountTarget` (`kind: 'host' | 'volume'`) and isolated one-shot container helpers (`entrypoint: []`, `user: '0:0'`, `networkMode: 'none'`, positional `argv` paths, `:ro` temp input dir for writes/touch, in-place overwrite preserving permissions) so reading, editing, creating, renaming, and deleting files/folders inside named volumes work seamlessly without host mountpoint access.
- **Tests** — added 12 TDD unit tests in `backend/src/services/__tests__/volumeFileOps.test.ts` covering base64 reads, temp-dir cleanup, exit code mapping (`400`/`404`/`409`/`413`), traversal rejection, and root deletion guards.

## v1.14.6 — 2026-12-29

Fixed file manager text editor and Ctrl+F search panel clipping inside `ServerSettingsModal`.

### 🐛 Fixed

- **File editor modal containment (`ServerSettingsModalLayout.tsx`, `FileManagerTab.tsx`)** — removed `pal-island` (`backdrop-filter: blur(14px)`) from `ServerSettingsModalLayout` (keeping rounded border + shadow) so child `fixed inset-0` modals are no longer trapped inside the settings dialog, and rendered the `FileManagerTab` editor via `createPortal(..., document.body)` with `md:rounded-3xl`.
- **CodeMirror search panel wrapping (`CodeEditor.tsx`)** — enabled `flexWrap: 'wrap'` with comfortable padding/gap on `.cm-panel.cm-search` so the Ctrl+F bar never overflows or clips.

## v1.14.5 — 2026-12-29

Comprehensive security hardening, code quality fixes, and expanded unit test coverage (`245 → 294` passing tests across deploy, backend, and frontend).

### 🛡️ Security

- **Server read & WebSocket access control (`backend/src/routes/servers/read.ts`, `websocket/subscriptions.ts`, `websocket/broadcaster.ts`)** — enforced `buildServerAccessVisibility` / `userHasServerAccess` on `GET /api/servers`, `GET /api/servers/:id`, `servers:snapshot`, and `servers:created|updated|deleted` broadcasts so authenticated users cannot enumerate or observe servers they do not have access to.
- **Backup `basePath` traversal guard (`backend/src/utils/fsBrowser.ts`, `routes/backups.ts`)** — exported `isPathInsideArea`, rejected raw `..` segments and null bytes before normalization in `resolveSafeChildPath`, and enforced `isPathInsideArea(location.basePath, ...)` on archive read, rename, restore, and delete routes.
- **LinuxGSM backup argv safety (`backend/src/services/serverBackups.ts`)** — replaced shell string interpolation (`execShellCommand`) with `sanitizeLinuxGsmScriptName` + `execInContainer` argv execution.
- **Response & resource hardening** — added `X-Content-Type-Options: nosniff` on download and inline backup responses, bounded `downloadTokens` (`MAX_DOWNLOAD_TOKENS = 1_000`) with expired/oldest eviction, added `Permissions-Policy` in `frontend/nginx.conf`, expanded `.dockerignore` (`deploy`, `data`, `servers`, `update-backups`, `*.pem`, `*.key`), switched `deploy/tools/reset-admin-password.sh` to atomic same-directory `mktemp` + `chmod 0640` + `mv`, added `EXIT` trap cleanup in `deploy/lib/render-compose.sh`, and scoped `.github/workflows/images.yml` top-level permissions to `contents: read`.

### 🐛 Fixed

- **Backend reliability (`middleware/auth.ts`, `utils/docker/logs.ts`)** — added `res.headersSent` guard in central `errorHandler` and destroyed late-resolving `container.logs` streams after `stop()`.
- **Frontend reliability & a11y (`ChangePasswordModal.tsx`, `appStorage.ts`, `PlayersModal.tsx`, `ServerSettingsModalLayout.tsx`, `LogPromptToasts.tsx`)** — stopped trimming passwords and cleared auto-close timeout on unmount/close; cleared `gp_servers_view`, `gp_filemanager_positions`, and `gp_console_height` in `clearAppCache()`; added focus trap, body scroll lock, Escape, and backdrop close to `PlayersModal`; added `aria-label="Close"` on `ServerSettingsModalLayout`; routed dynamic toast links through `toSafeHttpUrl()`.

### 🧪 Tests

- Added **49 new tests** across deploy (`compose-validation.test.mjs`), backend (`fsBrowser`, `downloadTokens`, `ports`, `httpValidation`, `apiSerialization`, `routeErrors`, `auth`, `linuxgsm/console`), and frontend (`appStorage`, `uploadHelpers`, `apiHelpers`, `realtimeMessages`, `providerCapabilities`, `miscHelpers`).

## v1.14.4 — 2026-12-29

Fixed File Manager listing (`"Failed to list files"`) for **named volumes** when the panel backend runs inside a container without direct host access to Docker/Podman volume mountpoints.

### 🐛 Fixed

- **Named volume file listing fallback (`backend/src/services/volumeFileListing.ts`, `fileExplorer.ts`)** — when `resolveServerMountHostDir` returns `null` for a `mode: 'volume'` mount, `listServerFiles` now lists the directory via a short-lived, read-only, network-isolated (`networkMode: 'none'`, `entrypoint: []`, `user: '0:0'`) one-shot container using argv-passed paths (no shell interpolation), NUL-delimited parsing, and proper `400`/`404` status mapping for symlinks, missing paths, and non-directories.
- **Explicit `501` error messages (`backend/src/utils/routeErrors.ts`, `fileExplorer.ts`)** — allowed intentionally flagged `501` (`publicMessage: true`) errors through `getPublicErrorMessage` so unsupported host-path-only operations on inaccessible named volumes return a clear explanation instead of a generic error.

## v1.14.3 — 2026-12-29

Bound dark-mode accent/text tokens dynamically to active theme family (fixing green accents inside Catppuccin Mocha), improved `Log/Console` button contrast, and widened the install modal to eliminate right-edge button clipping.

### 🐛 Fixed

- **Dynamic dark-mode accent tokens (`globals.css`, `charts/theme.ts`)** — replaced hardcoded Pal green values in `.dark` (`--color-cyan-*`, `--gp-text-*`) and `ODS_CHART_THEME.cpu` / `progressCpu` with `var(--pal-*)` so console active tab, connection links, CPU bars, and badges accurately follow Catppuccin Mocha Mauve (`#cba6f7`) and any future theme family.
- **`Log/Console` button contrast (`GameServersDesktopTable.tsx`)** — applied `!text-[var(--pal-primary-foreground)]` on `bg-[var(--pal-primary)]` so dark ink renders sharply on Catppuccin Mocha Mauve and Pal Dark lime.
- **Install modal right-edge clipping (`InstallGameServer.tsx`)** — widened `ConfigModal` from `max-w-lg` to `max-w-xl` and added `min-w-0 w-full` on `MountSection` inputs so `Add volume` and `Add` controls never clip on the right edge.

## v1.14.2 — 2026-12-29

Fixed sidebar user menu popup clipping on desktop and mobile.

### 🐛 Fixed

- **User menu popup clipping (`Sidebar.tsx`)** — rendered the 3-dot user menu via `createPortal(..., document.body)` with dynamic viewport-clamped `fixed` positioning, `Escape` focus return, and `overflow-x-hidden` on `<aside>` so icons, `THEME` heading, and menu items are never clipped by the sidebar scroll container.

## v1.14.1 — 2026-12-29

Updated **SCP:SL** and **SCP:SL (EXILED)** image tags from `:1.0.0` to **`:1.1.0`** (`pal-game-images` commit `bed22f3`, full ANSI color output + `LocalAdmin` PTY ANSI support).

### ⬆️ Updated

- `ghcr.io/flaouve/pal-game-images-scp-sl:1.1.0`
- `ghcr.io/flaouve/pal-game-images-scp-sl-exiled:1.1.0`

## v1.14.0 — 2026-12-29

Added Catppuccin theme family (Latte light & Mocha dark) alongside the Pal botanical theme, with a theme family switcher in the user menu.

### ✨ Added

- **Catppuccin theme family (`pal-tokens.css`, `palTheme.ts`, `ThemeContext.tsx`, `index.html`)** — added `Latte` (light) and `Mocha` (dark) palettes activated via `html[data-theme='catppuccin']`, persisted in `localStorage` (`themeFamily`) with flash-free startup and synced `<meta name="theme-color">`.
- **Theme family selector (`Sidebar.tsx`)** — added **Theme** picker (`Pal` / `Catppuccin`) inside the 3-dot user menu; the Sun/Moon toggle switches light/dark within the active theme family.

### 🧪 Tests

- Extended `frontend/utils/__tests__/palTheme.test.ts` to validate hex tokens and WCAG AA contrast across all 4 theme combinations (`Pal` light/dark, `Catppuccin` Latte/Mocha) plus `resolveInitialThemeFamily()`.

## v1.13.2 — 2026-12-29

Updated **SCP:SL** and **SCP:SL (EXILED)** image tags to semantic version `:1.0.0` (replacing `:sha-478e104`) after `pal-game-images` switched to versioned `major.minor.patch` releases with English scripts/logs (`808e992`).

### ⬆️ Updated

- `ghcr.io/flaouve/pal-game-images-scp-sl:1.0.0`
- `ghcr.io/flaouve/pal-game-images-scp-sl-exiled:1.0.0`

## v1.13.1 — 2026-12-29

Pal branding for SCP:SL images, rounded floating-island volume/bind mount cards, and cleaner port/number inputs.

### 🎨 Fixed & Improved

- **Pal logo for Pal-hosted images (`providerBranding.ts`)** — added `resolveDisplayProvider()` so SCP:SL (`scp-sl`, `scp-sl-exiled`, `pal-game-images`) shows the Pal icon (`/pal-icon.png`) instead of the OVHcloud logo in `InstallGameServer`, `GameVersionModal`, and `ServerSettingsModalLayout`.
- **Named volume & bind mount UI (`InstallGameServer.tsx`, `ContainerConfigTab.tsx`)** — redesigned mount rows as rounded Pal island cards (`rounded-2xl`) with segmented pill toggles (`Volume` / `Bind mount`), status pills, and rounded inputs.
- **Number/port input arrows & rounded corners (`globals.css`, `ProviderBadge.tsx`, `ServerSettingsModalLayout.tsx`)** — hid jagged native OS number spinners (keyboard arrow stepping remains intact), converted `External` provider badges to pill shape, and rounded the windowed `ServerSettingsModal` to `rounded-3xl`.

### 🧪 Tests

- Added `frontend/utils/__tests__/providerBranding.test.ts` (3 tests).

## v1.13.0 — 2026-12-29

Switched new game server mounts to real **Docker/Podman named volumes** (`gp-s<serverId>-<key>`) while preserving **host bind mounts** (legacy auto-path and optional custom `hostPath`) as an explicit selectable option with full backwards compatibility for existing servers.

### ✨ Added

- **Managed named volume API helpers (`backend/src/utils/docker/volumes.ts`)** — `buildManagedVolumeName`, `ensureVolume`, `removeVolume`, `listManagedVolumesForServer`, `inspectVolumeMountpoint`, and `removeManagedVolumesForServer` with `gamepanel.managed`, `gamepanel.serverId`, and `gamepanel.mountKey` labels.
- **Mount mode (`volume` | `bind`) & optional `hostPath`** — extended `normalizeMountsPayload`, `parseStoredMounts` (legacy rows without `mode` safely default to `'bind'`), `ServerMountPath`, `ensureServerMountDirs`, `resolveServerMountHostDir`, and `removeServerMountStorage`.
- **Lifecycle cleanup & storage integration** — removes managed named volumes on server delete, install cancellation, hard wipe, and reconfigure (when removed or mode-switched); supports inaccessible containerized volume mountpoints in `fileExplorer.ts` (`501`), `diskUsage.ts` (graceful skip), and `fullImageSnapshots.ts` (read-only one-shot container `tar` fallback with `entrypoint: []`, `user: '0:0'`, and `networkMode: 'none'`).
- **Frontend mount mode selector** — added per-row `Volume` / `Bind mount` selector and conditional optional `Host path` input in `InstallGameServer.tsx` and `ContainerConfigTab.tsx`, preserving legacy `mode` on existing servers.

### 🔒 Security

- Restricted custom bind mount `hostPath` creation/editing to root administrators (`req.user?.isRoot`, HTTP `403`).
- Normalized custom `hostPath` with `path.posix.normalize`, rejected `:` in host/container paths, expanded blocked system roots (`/etc`, `/proc`, `/sys`, `/dev`, `/boot`, `/root`, `/run`, `/var/run`, `/var/lib/docker`, `/var/lib/containers`, `/usr`, `/bin`, `/sbin`, `/lib`, `/lib64`), checked `fs.realpath` against blocked roots, and skipped `chownRecursive` / automatic deletion for user-supplied custom host paths.
- Validated volume names in `removeVolume`/`inspectVolumeMountpoint` and enforced the `gp-s<serverId>-` prefix in `removeManagedVolumesForServer`.

## v1.12.0 — 2026-12-29

Added **Vanilla vs EXILED** edition selection for **SCP: Secret Laboratory** (matching Minecraft's `GameVersionModal` flow) and updated both Pal images to `sha-478e104` with `STEAM_BETA` support.

### ✨ Added

- **SCP:SL EXILED edition (`scp-sl-exiled`)** — added `ghcr.io/flaouve/pal-game-images-scp-sl-exiled:sha-478e104` with `EXILED_AUTO_UPDATE`, `EXILED_VERSION`, `EXILED_PRE_RELEASE`, `STEAM_BETA`, and `STEAM_BETA_PASSWORD` env support.
- **Edition picker (`GameVersionModal.tsx`, `unifiedGameCatalog.ts`)** — selecting **Pal Game Images** for SCP:SL now prompts between **Vanilla** and **EXILED** before opening the install config modal.
- **Validation & tests** — updated `backend/src/providers/ovhcloud/images/scpSl.ts` (validating `STEAM_BETA` and `EXILED_VERSION` refs and storing `edition: 'vanilla' | 'exiled'`), `scpSl.test.ts`, and `unifiedGameCatalog.test.ts`.

### ⬆️ Updated

- Updated `scp-sl` image tag from `sha-892030a` to `sha-478e104` with `STEAM_BETA` / `STEAM_BETA_PASSWORD` defaults.

## v1.11.1 — 2026-12-29

Show **Pal Game Images** branding instead of OVHcloud in the install provider choice modal for custom Pal images (such as SCP:SL).

### 🐛 Fixed

- **`ProviderChoiceModal.tsx` & `ProviderBadge.tsx`** — added `providerSource?: 'ovhcloud' | 'pal'` support (using `/pal-icon.png` and `"Pal Game Images"` / `"Custom pre-configured game image"` copy) so `scp-sl` and future `pal-game-images` entries are no longer labeled as OVHcloud.
- **`unifiedGameCatalog.ts` & `unifiedGameCatalog.test.ts`** — tagged `scp-sl` with `providerSource: 'pal'` and added a corresponding unit test assertion.

## v1.11.0 — 2026-12-29

Added vanilla **SCP: Secret Laboratory (SCP:SL)** support via the `ovhcloud` adapter architecture, backed by the external `pal-game-images` GHCR image (`ghcr.io/flaouve/pal-game-images-scp-sl:sha-892030a`).

### ✨ Added

- **Backend SCP:SL adapter & backups** (`backend/src/providers/ovhcloud/images/scpSl.ts`, `images/scpSl/backups.ts`, `adapters/scpSl.ts`, `serverMetadata.ts`, `adapters/registry.ts`) — console command (`/app/send-command.sh`), hot/cold backup (`/app/backup.sh`), restore (`/app/restore.sh`), and hard wipe support with `gameserver` (`10001:10001`).
- **Frontend SCP:SL catalog** (`ovhcloudCatalog.ts`, `unifiedGameCatalog.ts`, `wipeModes.ts`) — pinned to immutable image tag `sha-892030a`, `7777/udp`, explicit `ACCEPT_SCPSL_EULA` opt-in (`FALSE` default), and `scpsl` LinuxGSM mapping.
- **Tests** — added backend unit tests (`images/__tests__/scpSl.test.ts`) and updated `unifiedGameCatalog.test.ts`.

### 🔒 Security

- Blocked dangerous loader/shell environment variables (`LD_PRELOAD`, `LD_LIBRARY_PATH`, `LD_AUDIT`, `BASH_ENV`, `ENV`, `PATH`, `HOME`, `SHELL`, `IFS`), control characters, out-of-range `SERVER_PORT`, and `SERVER_CONFIG_DIR` paths escaping `/data`.
- Canonicalized restore archive paths via `input.resolvedApiPath` + `path.posix.resolve('/backups', ...)` with strict `/backups/` containment check, and used `OVHCLOUD_DOCKER_STOP_TIMEOUT_SECONDS` (70s) when stopping running containers before restore.

## v1.10.3 — 2026-12-29

Full frontend theme sweep removing all remaining legacy dark-navy modal/component surfaces in favor of Pal floating-island tokens.

### 🐛 Fixed

- **`GameVersionModal.tsx`** — redesigned Minecraft server type picker with `createPortal(..., document.body)`, `useFocusTrap` / `Escape`, `useBodyScrollLock`, descriptions, and Pal floating-island styling.
- **Remaining modals & dialogs** — migrated `ChangePasswordModal.tsx`, `PanelUpdateModal.tsx`, `Sidebar.tsx` legal modal, `UsersPanel.tsx` (now using `<UserAvatar />`), `UserEditDialog.tsx`, `GameServersTableDialogs.tsx`, `GameServersDesktopTable.tsx`, `GameServersMobileList.tsx`, `ErrorBoundary.tsx`, `ContainerConfigTab.tsx`, `ProjectZomboidModsSection.tsx`, and `GameConfigAdvancedLinks.tsx` to canonical `--pal-*` tokens (`0` legacy navy backgrounds remaining in `frontend/components/`).

## v1.10.2 — 2026-12-29

Fixed modal portaling inside the floating sidebar, aligned game server grid cards, and themed provider choice, install, and user dialogs to the Pal floating-island palette.

### 🐛 Fixed

- **`ProfileModal` positioning (`Sidebar` backdrop-filter containing block)** — rendered `ProfileModal` (and `ProviderChoiceModal`) via `createPortal(..., document.body)` so they always center cleanly in the viewport instead of being trapped inside the floating sidebar dock.
- **`ProviderChoiceModal` & `InstallGameServer` styling** — migrated provider selection and LinuxGSM/OVHcloud install config dialogs to Pal floating-island light/dark surfaces with crisp hover states.
- **`GameServerCard` & `GameServersGrid` alignment** — replaced absolute status badge overlap with a flex header row, made cards equal-height (`flex h-full flex-col`) with `mt-auto` aligned action buttons, and updated colors to Pal tokens.
- **`CreateUserDialog` & `UserEditDialog` theming** — replaced legacy hardcoded dark-navy colors (`#0f172a`, `#1f2937`, `#111827`, `#0b1220`) with cohesive Pal light/dark island styling.

## v1.10.1 — 2026-12-29

Floating islands ("uçan adacıklar") UI layout refinement preserving the Pal botanical light & dark color system.

### 🎨 Changed

- **Floating islands layout (`pal-tokens.css`, `pal-motion.css`, `Sidebar.tsx`, `AppShell.tsx`, `DashboardOverview.tsx`, `Login.tsx`)** — added frosted translucent island surfaces (`--pal-island-bg`, `backdrop-filter: blur(14px)`), soft layered floating shadows (`--pal-shadow-island`), detached rounded desktop sidebar dock, floating mobile header bar, atmospheric drifting sky orbs, and subtle hover lift (`prefers-reduced-motion` respected).

## v1.10.0 — 2026-12-29

Animated Pal UI polish with live server overview, user profile avatar upload & Gravatar support, and removal of external News/Resources panels.

### ✨ Added

- **User profile avatar upload & Gravatar (`backend/src/utils/avatar.ts`, `backend/src/routes/avatar.ts`, `ProfileModal.tsx`, `UserAvatar.tsx`)**:
  - Supports **PNG, JPG, GIF, and WebP** uploads up to **2 MB** with strict server-side **magic-byte validation** (SVG/HTML/executables rejected).
  - Files stored with UUID filenames, `0o700`/`0o600` permissions, symlink-safe `O_NOFOLLOW` reads, and `X-Content-Type-Options: nosniff`.
  - Authenticated avatar fetching via Blob + `ObjectURL` (with proper cleanup/revocation) so `Authorization: Bearer` tokens are always respected.
  - **Gravatar support** storing only the SHA-256 email hash (no raw email saved in DB) with strict HTTPS URL building.
  - Database migration `0002_users_add_avatar_fields` (`avatar_mode`, `avatar_filename`, `gravatar_hash`, `avatar_updated_at`).
- **Live `DashboardOverview` & Pal motion system (`frontend/styles/pal-motion.css`)** — replaces the empty News banner with an animated, `prefers-reduced-motion`-aware server overview card (online/total/players/busy/stopped counts, mascot hover/float, ambient orbs, tab entrance transitions, and quick Install CTA).

### 🧹 Removed

- Removed `NewsPanel` (external publisher news API) and `Resources & Tutorials` UI tabs/components (`getNews`, `getResources` removed from `api.ts`). Game catalog endpoints (`linuxgsm/metadata`, `minecraft`, `project-zomboid/branches`, `frameworks`) remain intact.

### 🧪 Tests

- Added backend `src/utils/__tests__/avatar.test.ts` (11 tests: magic bytes, 2 MB limit, SVG rejection, Gravatar SHA-256 & URL validation, `0o600` permissions, symlink/traversal defense).
- Added frontend `utils/__tests__/avatarHelpers.test.ts` (5 tests) and `utils/__tests__/dashboardSummary.test.ts` (2 tests).

## v1.9.0 — 2026-12-29

Pal Game Panel botanical light & dark theme redesign, canonical design token system, and UI de-cluttering while preserving all backend features.

### 🎨 Added & Changed

- **Canonical Pal design token system (`frontend/styles/pal-tokens.css`, `frontend/utils/palTheme.ts`)** — unified light and dark palettes derived from `pal-icon.png` / `pal-mascot.png` (leaf/potion green, deep moss, harvest carrot, sage/forest surfaces) replacing legacy hardcoded OVHcloud blue (`#000e9c`, `#0050d7`, `#157eea`) overrides.
- **Native light & dark mode shell** — refactored `ods-dark.css`, `ods-light.css`, and `globals.css` around `--pal-*` CSS custom properties; updated `ThemeContext.tsx` and `index.html` to respect `prefers-color-scheme` and sync `<meta name="theme-color">`.
- **Redesigned `Login`, `Sidebar`, `AppShell`, and chart palette** — theme-aware login card with mascot and quick theme toggle, unified light/dark sidebar and mobile header (removing the bolted-on navy block in light mode), and botanical chart colors (`charts/theme.ts`).
- **Component accent unification** — migrated `gameServersTable/` (7 files), `serverSettings/` (`theme.ts`, `BackupMethodChoiceModal.tsx`, `BackupTab.tsx`, `FileManagerTab.tsx`, `GameConfigAdvancedLinks.tsx`), `PanelUpdateModal.tsx`, and `UserEditDialog.tsx` to Pal semantic tokens with accessible contrast in both modes.

### 🧪 Tests

- Added `frontend/utils/__tests__/palTheme.test.ts` (6 tests verifying valid hex tokens, WCAG AA contrast ratios for light/dark text and primary buttons, initial theme resolution, and chart colors).

## v1.8.2 — 2026-12-29

Dependency security upgrades, full-snapshot backup warning fix, legal modal cleanup, changelog backfill, and backup action unit tests.

### 🔒 Security & Dependencies

- **Backend `npm audit fix` (non-breaking)** — reduced vulnerabilities from 15 to 5 (0 critical). Resolved runtime-reachable advisories including `proxy-addr`, `body-parser`, `ws`, `@grpc/grpc-js`, `http-cache-semantics`, `tar-fs` (via `dockerode` `4.0.12`), and `brace-expansion`. Remaining 5 findings (1 high `tar`, 4 moderate `glob`/`minimatch`/`uuid`) are build-time/transitive (`node-gyp`/`sqlite3` and `dockerode@4.x` `uuid@10`).
- **Frontend `npm audit fix` (non-breaking)** — reduced vulnerabilities from 17 to 0 (`axios`, `follow-redirects`, `zod`, `vite`, `cross-spawn`, `parse5`, `source-map-js`, and ESLint/toolchain packages).

### 🐛 Fixed

- **Full-snapshot busy/running warning (`BackupMethodChoiceModal`, `ServerSettingsModal`, `actionHandlers`)** — choosing **Full snapshot (Image + Data)** (or triggering it directly on custom images) now checks whether the server is running and shows the warning modal with `pendingBackupMode='full-image'` instead of starting immediately.
- **Legal modal contact details (`Sidebar.tsx`)** — replaced remaining `[contact email]` placeholder and OVHcloud 1007 support reference with Pal Labs (Maintainer: Deniz) and the repository's GitHub Issues link.

### 📝 Documentation

- **Changelog backfill (`CHANGELOG.md`)** — added missing `v1.7.0` section (Podman & SELinux support, GitHub Actions CI/CD workflows) and PR #2/#3 notes (provider choice modal, Pal Game Panel rebrand & PNG mascot assets) under `v1.8.0`.

### 🧪 Tests

- Extracted pure backup execution/warning helpers into `frontend/utils/backupActionHandlers.ts` and added 11 unit tests in `frontend/utils/__tests__/actionHandlers.test.ts`.

## v1.8.1 — 2026-12-29

Security hardening, reliability fixes, Docker/Compose validation, and accessibility improvements following `v1.8.0`.

### 🔒 Security & Hardening

- **Full snapshot backups (`fullImageSnapshots.ts`)** — prevent TOCTOU symlink races and live-file size mismatches with `O_RDONLY | O_NOFOLLOW` + fd `stat()`, enforce restrictive artifact permissions (`0o700` dirs / `0o600` files), add per-server concurrency locking (`409 Conflict`), stop reflecting raw input in snapshot name validation errors, and normalize backup container paths.
- **Docker image export (`docker/images.ts`)** — log temporary snapshot image cleanup failures, unlink partial `image.tar` on failure, and create export files with `0o600`.
- **Docker Compose & Nginx** — parameterize host ports (`${HTTP_PORT:-80}:80`, `${HTTPS_PORT:-443}:443`) to preserve ACME HTTP-01 compatibility, remove unconditional Podman-only `security_opt: label=disable`, add root `.dockerignore`, add hardened `frontend/nginx.conf` (SPA fallback, `server_tokens off`, security headers, gzip), and stop copying `package-lock.json` into backend runtime image.
- **Update check timeout (`panelUpdates.ts`)** — add `10s` `AbortSignal.timeout` to GitHub releases fetch.

### 🐛 Fixed

- **Streaming backup download errors (`routeErrors.ts`)** — guard `sendRouteError` with `res.headersSent` to prevent `ERR_HTTP_HEADERS_SENT`.
- **Backup route logging & listing (`routes/backups.ts`)** — validate `includeServerArtifact` before writing request audit log, include `snapshotName` in full-snapshot completion logs, and allow missing native backup dir 404 fallback for `linuxgsm`.
- **Frontend backup state & modal a11y** — default `supportsFullSnapshot` to `false` before capabilities load, reset backup state and guard stale responses on `serverId` change in `useBackupState`, and add `useFocusTrap` / `Escape` / `useBodyScrollLock` / dialog ARIA attributes to `ProviderChoiceModal` and `BackupMethodChoiceModal`.

### 🧪 Tests

- Added `deploy/tests/compose-validation.test.mjs` (Docker Compose, Dockerfile, `nginx.conf`, `.dockerignore`, and deploy shell syntax validation).
- Expanded `fullImageSnapshots.test.ts` (static error message, concurrent snapshot `409`, `.tmp-*` ignoring, traversal mount key skipping, `0o700`/`0o600` permissions) and `releasesUrl.test.ts` (scheme/lookalike/encoding/case edge cases).

## v1.8.0 — 2026-12-29

Adds an optional **Full Snapshot (Image + Data)** backup method alongside existing game-specific backups, introduces the **Pal Game Panel** rebrand, and adds provider selection for shared games.

### ✨ Added

- **Full snapshot backups (`full-image`)** — commit and export the container image (`image.tar`), archive all non-backup mounted data directories (`mounts/<key>.tar.gz`), and save container metadata (`manifest.json` with `envKeys` only, never secret env values).
- **Backup method choice modal** — servers with native backup support (OVHcloud, LinuxGSM) keep their default backup flow and ask whether to run a standard game backup or a full snapshot when clicking **Create backup now**.
- **Direct full snapshots for custom images** — `external` custom container images (and servers without native backup creation) trigger a `full-image` snapshot directly without prompting.
- **Provider choice modal (PR #2)** — games available on both OVHcloud and LinuxGSM now prompt the user to choose a provider.
- **Deployment templates** — added standalone `docker-compose.yml` and detailed `.env.example`.

### 🔧 Changed

- **Rebrand & mascot assets (PR #3)** — rebranded as **Pal Game Panel** by **Pal Labs (Deniz)** with updated `AUTHORS`, `CONTRIBUTORS`, `MAINTAINERS`, `NOTICE`, `README.md`, login/sidebar/app shell branding, and optimized PNG mascot assets (`pal-icon.png`, `pal-mascot.png`, `pal-mascot-doodle.png`) used directly instead of SVG wrappers.
- **Podman & SELinux support** — runtime-compatible commit/export with automatic temporary image tag cleanup and symlink/path-traversal protection.

## v1.7.0 — 2026-12-29

Adds **Podman** and **SELinux** runtime support and migrates CI/CD to **GitHub Actions**.

### ✨ Added

- **Podman & SELinux support (PR #1)** — added runtime detection and configuration helpers for Podman socket/CLI compatibility, SELinux bind mount relabeling (`:Z` / `:z`), and socket security options.
- **Deploy configuration** — added Podman socket/CLI and SELinux options to Compose deployment scripts, mounting `DOCKER_SOCKET` at a matching path inside the backend container.

### 🔧 Changed

- **CI/CD workflows** — replaced OVH CDS pipelines with GitHub Actions workflows for QA, tests, container image builds, and releases.
- **Repository links** — updated default update-check repository, releases API endpoint, and `IMAGE_SOURCE` labels to `flaouve/ovh-game-panel`.

### 🐛 Fixed

- **Socket validation & event reconnect** — hardened Podman socket validation, shared/private SELinux relabel handling (preserving literal uppercase `SELINUX_RELABEL=Z` as private), and Docker/Podman event stream reconnection.
- **Startup env loading** — loaded runtime environment before running startup backfill.

## v1.6.0 — 2026-09-22

Adds **Garry's Mod** and shows the **players connected** to each of your game servers, live.

### ✨ Added

- **Garry's Mod** — new OVHcloud game server image with full panel integration: installation with Steam branch selection and optional Counter-Strike: Source content, game settings, console commands, hard wipe, and Steam Workshop collection support.
- **Online players** — the game server list now shows how many players are connected to each server, live, in both the table and the grid view. Click the count to see who is online. Available on the compatible games; who can open the list is controlled by a new per-server permission.

### 🔧 Changed

- Minor UI polish and consistency improvements.

### 🐛 Fixed

- **Installation — domain check** — installing on a machine whose `/etc/hosts` maps the domain to a loopback address used to fail with a generic domain/IP mismatch; the installer now names the actual cause and how to fix it.
- **Counter-Strike 2 — server name** — a server name containing spaces is now kept whole instead of being cut at the first space when the settings are saved.
- **Updates — environment file** — the file holding the panel's settings is now completed by the same step that generates the container stack, so a panel updated from an older version can no longer end up missing a value the new stack expects.
- Various minor UI fixes.

## v1.5.0 — 2026-09-10

Adds **Valheim**, rebuilds the **game settings** screen for every OVHcloud game, and puts the panel and its game servers on a **shared Docker network**.

### ✨ Added

- **Valheim** — new OVHcloud game server image with full panel integration: installation, game settings, backups & restore, soft and hard wipe, and BepInEx installation with mod management.

### 🔧 Changed

- **Game settings, rebuilt** — game settings are now grouped by theme (World, Gameplay, Players, Security & access, Performance…) instead of one long flat list, and are checked before being saved. Under the hood the whole settings layer was rewritten on a single shared foundation, so it stays cleaner to maintain and quicker to extend.
- **Panel ↔ game server networking** — the panel now runs on two explicit Docker networks, one for the web entry point and one shared with the game containers, so the backend reaches the game servers directly. Existing servers are moved onto it automatically on update.
- **Security refresh** — panel dependencies and the game server images were reviewed and updated again to cut down on known vulnerabilities.
- Minor UI polish and consistency improvements.

### 🐛 Fixed

- **File Manager — editor search** — the search panel in the file editor no longer closes on its own while you type.
- Various minor UI, installation, and update fixes.

## v1.4.0 — 2026-08-25

Adds **Minecraft Forge**, a **mods & plugins catalog** for Minecraft Java servers, and **automatic Java version selection**.

### ✨ Added

- **Minecraft Forge** — new OVHcloud game server image with full panel integration: installation with Minecraft and Forge version selection, game settings, console commands, backups & restore, operators, whitelist and bans, and mods. Available on Java 8, 17, 21, and 25.
- **Mods & plugins catalog** — browse and install Minecraft mods and plugins from Modrinth without leaving the panel: search, pick a compatible version, and install in one click (plugins on Paper, mods on Fabric, NeoForge, and Forge). Installed addons can be updated, enabled, or disabled from the panel.
- **Automatic Java version** — when installing a Minecraft Java server, the Java runtime is now resolved from the selected Minecraft version instead of being left to you; the recommended one is marked and can still be overridden.

### 🔧 Changed

- **Console performance** — the live console copes with high log volume much better: updates are batched, timestamps are computed once, and switching between date and time no longer reprocesses the whole buffer.
- **Security refresh** — panel dependencies and container base images were reviewed and updated across the app and the game server images.
- Minor UI polish and consistency improvements.

### 🐛 Fixed

- Various minor UI fixes.

## v1.3.0 — 2026-08-11

Adds **Rust**, a **Grid view** for the server list, and **native browser downloads** in the File Manager.

### ✨ Added

- **Rust** — new OVHcloud game server image with full panel integration: installation, game settings, console commands, backups & restore, soft and hard wipe, and Oxide/uMod installation with plugin management.
- **Grid view for game servers** — switch the server list between the classic table and a card grid; the choice is remembered across sessions.

### 🔧 Changed

- **File Manager — downloads** — files and folders are now downloaded natively by the browser through a single-use link instead of being buffered in the page: real download progress, no size ceiling, and no more failures on large folder archives.
- **Duplicate server names** — a name already in use no longer blocks the install form: it is automatically suffixed with ` (1)`, ` (2)`… so deploying several servers for the same game just works.
- Minor UI polish and consistency improvements.

### 🐛 Fixed

- **Steam-based installs** — the automatic retry now only applies to the transient SteamCMD "Missing configuration" error; any other SteamCMD failure now stops immediately with its exit code instead of being retried in a loop (Counter-Strike 2, Palworld, Project Zomboid, Rust).
- **Project Zomboid — Advanced Configuration** — the configuration links pointed at the `servertest` files whatever the server's actual name; they now follow it, and also expose the spawn points and spawn regions files.
- Various minor UI and console fixes.

## v1.2.0 — 2026-07-29

Adds **Project Zomboid**, a generic **server wipe**, and **archive extraction** in the File Manager.

### ✨ Added

- **Project Zomboid** — new OVHcloud game server image with full panel integration: installation, game settings, console commands, backups & restore, a build/branch selector, and a mods manager that auto-resolves Steam Workshop items (Workshop ID → Mod ID) with per-mod enable/ordering.
- **Server wipe** — reset a server without rebuilding it by hand: a *soft wipe* resets the world and player progression while keeping the configuration, mods, and backups; a *hard wipe* reinstalls the server from scratch while keeping its configuration. Available per game.
- **File Manager — archive extraction** — upload a `.zip`, `.tar.gz`, `.tgz`, or `.tar` and extract it directly on the server in one action, instead of uploading hundreds of files one by one.

### 🔧 Changed

- **Minecraft & Hytale memory** — the JVM heap now sizes itself to about 75% of the container's RAM when `JAVA_XMX` is unset, instead of defaulting to a fixed 6 GB.
- **File Manager** — hidden files (dotfiles) are hidden by default, with a toggle to reveal them.
- Minor UI polish and consistency improvements.

### 🐛 Fixed

- **File Manager — uploads** — large multi-file uploads are now reliable: files upload with bounded concurrency and automatic retry instead of all at once, which previously caused random upload failures.

## v1.1.0 — 2026-07-10

Adds **Palworld** support, improves live logs and server status tracking, and reworks the per-game configuration UI.

### ✨ Added

- **Palworld** — new OVHcloud game server image with full panel integration: installation, game settings (with a generated admin password), console commands, backups & restore, and Advanced Configuration links (`PalWorldSettings.ini`).
- **"Update on start" toggle** for Steam-based games (Counter-Strike 2 and Palworld): optionally run a SteamCMD update on every start (backed by an environment variable).
- **Resizable console** — drag the bottom handle to grow or shrink the console (height persisted across sessions), plus a fullscreen mode to view logs on the whole screen.
- GitHub issue templates for the project.

### 🔧 Changed

- **Live logs** are more reliable: the stream now auto-reattaches after a container restart, replays the recent backlog, and no longer mixes logs between servers/tabs.
- **Server status & health** reporting is more accurate and deterministic: `unhealthy` / `failed` states are shown distinctly instead of collapsing to "stopped", and install lifecycle/health tracking was hardened (Hytale now requires its UDP game port to be bound, not just the process).
- **Game settings UI** is unified across OVHcloud games (Minecraft / Hytale / Palworld) through a shared settings section with family-based detection; saving is scoped to environment variables (Save / Save & Restart).
- Console command input is disabled for images without a console (external images), consistent with the backend.
- Port labels clarified (Counter-Strike 2: "RCON" on TCP 27015; Palworld: "Steam Query" on UDP 27015).

### 🐛 Fixed

- Steam-based game installs (Counter-Strike 2, Palworld) now retry automatically on the transient SteamCMD "Missing configuration" error, so first-time installs no longer fail intermittently.
- Hytale installation progress bar is now proportional to the number of install steps.
- Various UI fixes (Advanced Settings opens only on config errors, boolean settings row layout, light-mode button label) and minor fixes.

## v1.0.0 — 2026-06-30

Stable release of OVHcloud Game Panel with a broader provider model, curated OVHcloud Docker images, improved file management, scheduled tasks, and container configuration workflows.

### ✨ Added

- Multi-provider server model — OVHcloud, LinuxGSM, and external — with every feature (installation, backups, console, configuration…) adapted per provider.
- OVHcloud game server images: Minecraft (Java Edition, Bedrock Edition, Paper, Fabric, NeoForge), Hytale, and Counter-Strike 2.
- Per-game management: settings & configuration, operators/admins, plugins & mods, whitelist & bans, and framework management (MetaMod / CounterStrikeSharp).
- External Docker image support with custom ports, environment variables, mounts, runtime identity, resource limits, and health checks.
- Container configuration for ports, mounts, environment variables, health checks, and CPU/RAM limits.
- File Manager with multi-mount browsing, file editing, uploads, downloads, and folder downloads.
- Scheduled tasks for restarts, backups, and custom commands.
- Backups and restores (provider-aware; restore supported for OVHcloud game server images).
- More detailed server, container, and health status tracking.
- Light theme.
- Built-in panel self-update.

### 🔧 Changed

- OVHcloud Game Panel is no longer limited to LinuxGSM workflows.
- Server configuration now stores provider, image, ports, mounts, environment, health check, resource limit, and runtime metadata.
- Server lifecycle actions are handled through Docker and provider-specific hooks instead of a LinuxGSM-only command model.
- Backup scheduling is handled through panel scheduled tasks instead of the beta LinuxGSM cron workflow.
- File access is handled through the built-in File Manager instead of SFTP.
- Console command workflows and container terminal workflows are separate.
- API and WebSocket timestamps are normalized to UTC ISO 8601 strings.
- User permissions were expanded to cover provider-specific features and scheduled tasks.
- Deployment scripts include updater configuration and deploy migration support.

### 🗑️ Removed

- SFTP management and host user management for server file access.
- SFTP host agent and SSH configuration assets.
- Beta-era LinuxGSM-only assumptions in server installation and lifecycle management.

### ⚠️ Upgrade Notes

- Data migration from `v1.0.0-beta.1` is not available in this release.
- A fresh OVHcloud Game Panel installation is required to use `v1.0.0`.

## 🎉 v1.0.0-beta.1 — 2026-04-21

Initial public beta of OVHcloud Game Panel.

### ✨ Added

- LinuxGSM-based game server management.
- Docker-based runtime for managed game servers.
- Game server installation from LinuxGSM-compatible server images.
- Server lifecycle actions: install, start, stop, restart, rename, and delete.
- Real-time installation progress through WebSocket updates.
- Server status, port information, live logs, and interactive console workflows.
- Per-server CPU and memory metrics with history views.
- Host monitoring for CPU, memory, disk, and network usage.
- Built-in file manager for server data and backup directories.
- LinuxGSM backup creation, listing, download, deletion, and retention settings.
- Backup and game update scheduling through LinuxGSM cron workflows.
- SFTP management for server file access.
- User administration with global permissions and per-server permissions.
- Activity history for server operations.
- Self-hosted deployment scripts with Docker, Traefik, HTTPS, and SQLite.

### 📝 Notes

- The application is distributed as an unmanaged self-hosted solution.
