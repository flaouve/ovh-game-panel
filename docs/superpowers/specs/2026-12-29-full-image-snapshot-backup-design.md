# Full Image Snapshot Backup — Design

## Intent & Why
Add an optional, provider-agnostic **full-image snapshot** backup method alongside existing game-specific backups. Users with standard game servers (OVHcloud, LinuxGSM) keep their native backup flow and get a choice modal on **Create backup now**. Users running custom/external container images (or OVHcloud images without native backup creation) trigger the full-image snapshot directly without being asked.

## Goals
- Keep all existing game-specific backup flows intact (`ovhcloud` native adapters, `linuxgsm` native backup).
- Add a new `full-image` snapshot backup containing:
  1. `image.tar` — container image + writable layer (`commit` + `save`).
  2. `mounts/<key>.tar.gz` — compressed tar archive of every configured mount directory, excluding backup/snapshot directories to prevent recursive self-backup.
  3. `manifest.json` — container/server metadata (`serverId`, `name`, `provider`, `dockerImage`, `dockerImageDigest`, `ports`, `mounts`, `healthcheck`, `resourceLimits`, `createdAt`, `envKeys` without secret values by default or flagged metadata — wait: to avoid leaking secrets in downloadable archives we store `envKeys` and non-secret metadata only, OR keep `env` clearly scoped inside the authenticated admin-only snapshot). Decision: store full `config` metadata excluding raw secret env values? Actually, for a true restore-grade snapshot, storing `env` in `manifest.json` can expose API keys/tokens if downloaded by a user with only `backups:download`. We store `envKeys: string[]` in `manifest.json` and document that secret env values must be re-supplied from the panel DB / vault on restore.
- Support listing, downloading (as ZIP), and deleting full-image snapshots through the existing `/api/servers/:id/backups` routes.
- On **Create backup now**:
  - When `supportsNativeBackup === true`: open a **Backup Method Choice Modal** (default game backup vs full snapshot with disk/time warning).
  - When `supportsNativeBackup === false` and `supportsFullSnapshot === true` (custom/external images, etc.): trigger `full-image` snapshot directly with no choice modal.

## Non-Goals
- Multi-instance game servers inside a single container (explicitly evaluated and rejected).
- Automated in-place restore from `full-image` snapshots in this iteration (returns `501` cleanly from restore route; Restore button hidden on `full-image` rows in UI).
- Renaming `full-image` snapshot directories (naming invariant enforced so detection/validation stays airtight).
- Replacing or modifying any game image scripts (`docker-images/`).

## Security & Reliability Controls
- Strict snapshot name validation: `^full-snapshot-\d{8}-\d{6}(?:-[a-z0-9]{4})?$`.
- Atomic write: create snapshot in `<serverRoot>/snapshots/.tmp-<name>`, rename to `<serverRoot>/snapshots/<name>` on success, remove `.tmp-*` on failure.
- Always delete the temporary committed Docker/Podman image tag in a `finally` block.
- Stream `image.get()` directly to disk (no buffering multi-GB tarballs in RAM).
- Skip symlinks and prevent path traversal when archiving mounts and when deleting snapshot directories (resolve real paths, assert strictly inside `<serverRoot>/snapshots/`).
- Check existing RBAC permissions (`backups:read`, `backups:create`, `backups:download`, `backups:delete`) on all operations.
- No new npm dependencies (uses existing `dockerode`, `tar-stream`, `node:zlib`, `node:stream/promises`, `node:fs/promises`).

## Approaches Considered
1. **Mount-only archive (`full-data`)** — Fast and small, works across all providers, but omits the container image and writable layer. Rejected by user.
2. **Docker commit + save only** — Captures image and writable layer, but omits host bind mounts where game saves live. Rejected by user.
3. **Full Snapshot (`full-image`: commit+save + mount archives + manifest JSON)** — Selected by user. Complete server snapshot stored per-server under `<serverRoot>/snapshots/`.
