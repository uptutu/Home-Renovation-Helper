# UI/UX deployment record — 2026-12-02

## Result

- Switched `zhuangxiu-helper` at `2026-12-02 18:06:13 Asia/Shanghai`.
- Release directory: `/opt/zhuangxiu/releases/uiux-20261202T094810Z`.
- Compose now selects `zhuangxiu-helper:uiux-20261202T094810Z`; its actual image ID on the server is `sha256:12a39dca3b6ddd6f89db32f98253ecaa15df467c8c1f52c9e6dbd58b082134d0`.
- The deployment request named candidate ID `sha256:ce83d943192c2591e38df8ddd7b36bc129033ccda8aae4004e79a807b0f7e0f2`. That ID was absent from the server. The release metadata and tag inspection identified `12a39dca…` as the image actually tagged for this release. It was independently tested before switching and its UI hashes matched the requested workspace files.
- The original running container reported image ID `sha256:29790ccb5803b3618cf62189416e1b878af8994074d2a8562eaf7e59cd0c20b3`. Docker no longer had that image object available for `docker image inspect`; its origin cannot be established from the current daemon metadata. The release record identifies `sha256:311941074dbd99fec8f292f2a347d255642e4489c866b5ec659d0762e443bd15` as the candidate base, tagged as the prior `latest` image. The prior container's UI matched the saved old source, and its writable diff contained only mount-point directories. This confirms the observed content but does not establish why image IDs `29790…` and `311941…` differ.

## Safeguards and rollback

- Saved the original source files in `/opt/zhuangxiu/releases/uiux-20261202T094810Z/source-before/`.
- Preserved the original Compose file at `/opt/zhuangxiu/releases/uiux-20261202T094810Z/docker-compose.yml.original`.
- Added `docker-compose.override.yml` to select the versioned candidate image. The original `latest` tag remains unchanged.
- Captured the old running container as the fixed rollback image `zhuangxiu-helper:rollback-uiux-20261202T094810Z`, ID `sha256:cc950b16291a785816f74956ff0b817bc370f4d1dba14414d0362a6a1e3b816f`.
- Roll back on the server with:

  ```sh
  bash /opt/zhuangxiu/releases/uiux-20261202T094810Z/rollback-uiux.sh
  ```

  The script restores the prior three UI source files, selects the saved rollback image through the Compose override, recreates only the `helper` service, and checks its health and static file hashes.

## Verification

- Tested the actual candidate image using a temporary container with an isolated `tmpfs` data directory and loopback port. The container was healthy, ran as UID 1000 (`node`), could write its temporary data directory, and served the three expected UI files. The temporary container was removed.
- Localhost GETs after switching: `/api/health` returned 200; `/`, `/app.js`, and `/styles.css` returned 200.
- HTTPS GETs after switching: `/api/health` and all three static resources returned 200. Static resource responses used `cache-control: no-cache`.
- HTTPS and localhost SHA256 values matched:
  - `index.html`: `c0883ccf2d669abb575a9aa9ff3b94623c2d375cb1402a6ddb794dbf3795ce32`
  - `app.js`: `896a86ec55d784b817ed6dad1ba4fa9401cba63aa5718595d8968a2dac5e86c1`
  - `styles.css`: `c524001524dd435cd0ce897e0caa9ec5c43acec39ad631a621f0d47243de5ed6`
- `/api/status` returned 404 before and after deployment on localhost and HTTPS. `/api/health` is the configured health endpoint.
- The running container is healthy and uses `node`, `unless-stopped`, `127.0.0.1:7101->7100`, `/opt/zhuangxiu/data:/app/data`, and the read-only zoneinfo mount. The six expected production environment variables remained set; values were checked without printing unrelated environment data.
- Other running containers retained the same IDs, images, status, and ports across the switch.
- The deployment lock and temporary candidate container were cleaned up.

## Not run

- Repository unit tests and UI smoke tests were not rerun during this production deployment. The candidate image was isolated and tested as described above.
- The prior image ID `29790…` has no inspectable image object on the server, so its image ancestry and the precise cause of its ID difference from base image `311941…` remain unknown.
