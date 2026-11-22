# Public website releases

The legacy application remains at `/wp-content/threejs-simulation/TetheredRing/index.html`.
The current November 2026 release is published alongside it at
`/wp-content/threejs-simulation/Nov-2026/`.

## Build

Build on the development computer. The webserver serves static files and does not run Vite or Node.
In PowerShell:

```powershell
$env:VITE_WEBSITE_PROFILE = 'true'
npm run build -- --base=/wp-content/threejs-simulation/Nov-2026/ --outDir .scratch/hosting-audit/nov-2026-build
Remove-Item Env:VITE_WEBSITE_PROFILE
```

`VITE_WEBSITE_PROFILE` applies `src/presets/websiteProfile.js` after the selected preset:
256 MiB terrain texture/height cache budget, at most 256 resident tiles, four concurrent tile loads,
and clouds and telemetry off initially. Auto quality starts at Balanced for a fresh visitor.
These are defaults; the simulation code and interactive controls remain available. They do not
constitute a cap on total browser/GPU memory.

The build output alone is not the complete release. Publish its JS/CSS/index plus the required
`models`, small runtime `textures`, `basis` transcoder, and selected `assets` data folders.
The November release includes global Earth tiles through level 4 with a correspondingly pruned
manifest; full Hawaii and Chimborazo terrain; Moon and two Moon regional sets; Hawaii close-up
ground; sea ice; and optional cloud maps. It excludes terrain backups, LOD debugging outputs,
source-data caches, node_modules, repository metadata and private website backups.

Use a fresh staging directory, verify the archive SHA-256 and file count, then rename the staging
directory into the dated release path. Never extract a new release over the legacy directory.
Validate HTTP responses and content types for JavaScript, WASM and KTX2, and test both the default
overview and EvidenceLedgerLinks preset in a browser before adding its navigation link.

## Navigation

The WordPress primary menu's `3D Sim` entry has two dated children: `Jul-2022` for the existing
legacy deployment (its main.js matches the July 6, 2022 release, commit 032f51719, apart from CDN URL repairs), and `Nov-2026` for the
modern release. Keep the original URL working for existing bookmarks.

## Release records

Deployment packaging metadata, menu snapshots, legacy entry-point checksums and browser captures
are stored locally under `.scratch/website-release/`. They contain no WordPress credentials.
The private log-cleanup configuration backup remains in the separate local temporary directory.
