# Rostudio

A Roblox-Studio-style place builder that lives on your phone: a studded
baseplate, part tools, a Properties panel with three-axis orientation,
transparency and CanCollide, textured materials, a Lighting panel with
day, sunset and night presets, a view cube, a camera joystick, a
SpawnLocation pad, a Play test mode that runs Script and LocalScript code with
an Output panel for prints and errors (errors show the script name and line),
undo/redo, and a `.rbxlx` export you can open in Roblox Studio. Every new
place starts with a Main Script, a LocalScript and a ModuleScript in the
Explorer.

Not affiliated with Roblox Corporation.

## Install

1. On your phone, open the newest release:
   <https://github.com/moliternostefania-stack/Rostudio/releases>
2. Download `rostudio-release.apk`.
3. Tap it and allow installing from this source when Android asks.

The app is Android 8.0 (API 26) or newer.

## Update

Install the newer APK **straight over the old one** — do not uninstall first, or
your saved places go with it. Android accepts the update only when it is signed
with the same key, so every build has to come from the project's release key
(see below). If Android refuses with "app not installed", the signatures differ
and the old copy has to be removed.

Your places are stored in the app's local storage on the device; there is no
account and nothing is uploaded.

## Take a place into Roblox Studio

In the studio, tap **Publish → Export .rbxlx**. On the phone the file goes to the
share sheet — send it to Drive, Files or email, then open it in Roblox Studio on
a computer with *File → Open*. In a browser the file downloads directly.

Parts arrive with their size, colour and rotation, and the baseplate templates
come with a 512 × 16 × 512 baseplate under the build.

## Build it yourself

```bash
npm install
npm run build          # typecheck + web bundle
npx cap sync android
```

Then, with a JDK 21 and the Android SDK installed:

```bash
cd android
./gradlew assembleRelease
```

The APK lands in `android/app/build/outputs/apk/release/app-release.apk`.

## Release signing

Updates only install over an existing copy when both are signed with the same
key, so the key is the one thing in this project that must never be lost.

Create one (once) and keep both files safe and off git — `.gitignore` already
excludes them:

```bash
cd android
keytool -genkeypair -v -keystore rostudio-release.jks -alias rostudio \
  -keyalg RSA -keysize 2048 -validity 10000

cat > keystore.properties <<'EOF'
storeFile=rostudio-release.jks
storePassword=THE_PASSWORD_YOU_CHOSE
keyAlias=rostudio
keyPassword=THE_SAME_PASSWORD
EOF
```

With `android/keystore.properties` in place, local release builds use that key
automatically.

### GitHub Actions

`.github/workflows/release.yml` builds the APK on every `v*` tag (attaching it to
the release) and on manual runs (as a workflow artifact). It reads the key from
repository secrets — add them under *Settings → Secrets and variables → Actions*:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `base64 -w0 android/rostudio-release.jks` |
| `ANDROID_KEYSTORE_PASSWORD` | the store password |
| `ANDROID_KEY_ALIAS` | `rostudio` |
| `ANDROID_KEY_PASSWORD` | the key password |

With no signing secrets a manual run still builds an APK, but it is signed with
a throwaway debug key, so it will not install as an update. A release run (a
`v*` tag or branch) instead attaches the release-signed `rostudio.apk` that is
already in the repository, so no unsigned APK is published. When you ship a new
build, commit its `rostudio.apk` to the repository so the fallback uses the
latest one.

To cut a release: `git tag v1.0 && git push origin v1.0`. Pushing a branch whose
name starts with `v` (for example `v1.0`) cuts the same release and creates the
tag.

## Development

```bash
npm run dev            # Vite dev server on :3000
npm run test           # Playwright smoke test: insert, select, nudge, typed size, undo/redo, delete
```

The smoke test drives a real browser, so install it once with
`npx playwright install --with-deps chromium` (the `--with-deps` part needs
root). The same suite runs in GitHub Actions on every push to `main` and on
pull requests, in `.github/workflows/smoke.yml`, split across parallel jobs
that run every test exactly once. Each job installs the browser with its
system dependencies itself.

## MCP settings

`.mcp.json` registers one HTTP MCP server called `rostudio`. It reads the
server address and token from the environment, so no secret is committed:

```bash
export ROSTUDIO_MCP_URL="https://your-mcp-server.example/mcp"
export ROSTUDIO_MCP_TOKEN="your-token"
```

For tools that do not expand variables, copy `.mcp.json` to
`.mcp.rostudio.json` and put the address and token in directly. Git ignores
that copy, so the token stays on your machine.

In the app, open a place, open the drawer and pick the **MCP** tab. It saves the
server URL and token with that place and shows the `.mcp.rostudio.json` text to
copy.

## Layout

- `src/viewport/` — Three.js scene: baseplate, sky, parts, tap handling.
- `src/runtime/` — the Luau interpreter and Play test script host.
- `src/parts.ts` — part model, 4-stud snapping, size and rotation maths.
- `src/history.ts` — undo/redo snapshots.
- `src/export/` — `.rbxlx` serialiser and the platform-aware save/share.
- `src/ui/` — studio shell, tool rail, drawers, sheets.
- `android/` — Capacitor Android project that wraps the built web bundle.
