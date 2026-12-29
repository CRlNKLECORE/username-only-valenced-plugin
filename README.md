# UsernameOnly (Valenced)

Port of [LSattar/username-only-kattu-plugin](https://github.com/LSattar/username-only-kattu-plugin)
for **Valenced** (Discord mobile client modification, API v1 / tested against Valenced `1.4.3`).

UsernameOnly forces Discord's mobile UI to prefer each account's canonical
`user.username` instead of:

- server nicknames
- friend nicknames
- global display names

Webhooks (`bot && discriminator === "0000"`) are left untouched. The plugin has
no network requests, analytics, telemetry, or runtime dependencies.

## Install in Valenced

### Option 1: Install from ZIP file (fastest)

1. Copy `build/dist/lsattar.username-only@1.0.0.zip` to your phone.
2. In Discord, open **Settings → Valenced → Plugins**.
3. Tap the **gear icon** (top right) to open **Advanced**.
4. Tap **Install from file** and select `lsattar.username-only@1.0.0.zip`.
5. Confirm the install prompt, enable **UsernameOnly** in the Plugins list, and
   reload Discord.

### Option 2: Install from the Valenced plugin repository (recommended)

1. In Discord, open **Settings → Valenced → Plugins → gear icon (Advanced)**.
2. Paste this URL into **Repository URL** and tap **Add repository**:

```text
https://crlnklecore.github.io/username-only-valenced-plugin/index.json
```

3. Go back to **Plugins**, tap the **+** button to browse plugins, and install
   **UsernameOnly**.
4. Enable **UsernameOnly** and reload Discord.

## Build & Verify

```bash
bun install
bun run check
```

Generated artifacts:

- `plugins/username-only/build/js/index.js` — Hermes-compatible Valenced JS bundle
- `build/dist/lsattar.username-only@1.0.0.zip` — installable Valenced plugin archive

## Key changes from the Kettu/Vendetta version

- Uses Valenced's native plugin format (`format: 1` manifest, `export default plugin({ start, stop })`, and `@valenced/plugin-cli` Hermes SWC bundler).
- Replaces `@vendetta/metro` / `@vendetta/patcher` with `@valenced/modules/finders`, `@valenced/discord/flux` (`Stores`), `@valenced/discord/utils/modules/finders` (`getModuleWithImportedPath`), and `@valenced/patcher` (`instead`).
- Supports lazy module loading (modules initialized after startup are patched automatically).
- Adapts `RowManager.prototype.generate` for modern Discord mobile (`row.type === 1`, zero-width space guard against native nickname restoration, and webhook exclusion).
- Unwraps `React.memo` and `React.forwardRef` components when patching presentation exports, and resets patch tracking cleanly across disable/re-enable cycles.
