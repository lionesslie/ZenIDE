#!/usr/bin/env bash
set -Eeuo pipefail
trap 'code=$?; printf "\nZenIDE AppImage build failed (exit %s). Check the error above.\n" "$code" >&2; exit "$code"' ERR

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
cd -- "$project_root"
output_dir="$project_root/Build"
mkdir -p -- "$output_dir"

if [[ "$(uname -s)" != Linux ]]; then
    printf 'ERROR: Run Build.sh on Linux to produce an AppImage. Use Build.bat on Windows.\n' >&2
    exit 1
fi
for tool in node npm cargo rustc pkg-config; do
    if ! command -v "$tool" >/dev/null 2>&1; then
        printf 'ERROR: Required build tool is missing: %s\n' "$tool" >&2
        exit 1
    fi
done
if ! pkg-config --exists webkit2gtk-4.1 gtk+-3.0; then
    printf 'ERROR: Install the Tauri Linux prerequisites (WebKitGTK 4.1 and GTK 3 development packages).\n' >&2
    printf 'See https://v2.tauri.app/start/prerequisites/#linux\n' >&2
    exit 1
fi

export CARGO_TARGET_DIR="$project_root/src-tauri/target"
unset CARGO_BUILD_TARGET
# Lets AppImage-based packaging helpers work on Linux systems without FUSE.
export APPIMAGE_EXTRACT_AND_RUN="${APPIMAGE_EXTRACT_AND_RUN:-1}"

printf '[1/5] Checking project dependencies...\n'
if ! npm ls --depth=0 >/dev/null 2>&1 || ! node node_modules/@tauri-apps/cli/tauri.js --version >/dev/null 2>&1; then
    npm ci --no-audit --no-fund
fi

if [[ -n "${ZENIDE_SIGNING_KEY:-}" && -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
    export TAURI_SIGNING_PRIVATE_KEY="$ZENIDE_SIGNING_KEY"
fi
export UPDATER_CONFIG="$output_dir/updater-build.json"
node -e "const fs=require('fs');const signed=!!process.env.TAURI_SIGNING_PRIVATE_KEY;const key=fs.readFileSync('src-tauri/updater.pub','utf8').trim();if(signed&&!key)throw Error('Updater public key is missing');fs.writeFileSync(process.env.UPDATER_CONFIG,JSON.stringify({bundle:{createUpdaterArtifacts:signed},plugins:{updater:{pubkey:key}}}));"

printf '[2/5] Checking TypeScript...\n'
npm run typecheck
printf '[3/5] Building the release application...\n'
npm run tauri -- build --no-bundle --config "$UPDATER_CONFIG"

printf '[4/5] Packaging the AppImage...\n'
npm run tauri -- bundle --bundles appimage --config "$UPDATER_CONFIG"
printf '[5/5] Collecting the AppImage in Build...\n'
shopt -s nullglob
artifacts=("$CARGO_TARGET_DIR/release/bundle/appimage/"*.AppImage)
artifact=""
for candidate in "${artifacts[@]}"; do
    if [[ -z "$artifact" || "$candidate" -nt "$artifact" ]]; then artifact="$candidate"; fi
done
if [[ -z "$artifact" ]]; then
    printf 'ERROR: Tauri did not produce an AppImage in %s/release/bundle/appimage.\n' "$CARGO_TARGET_DIR" >&2
    exit 1
fi
filename="${artifact##*/}"
cp -- "$artifact" "$output_dir/$filename"
chmod a+x -- "$output_dir/$filename"
if [[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]]; then
    cp -- "$artifact.sig" "$output_dir/$filename.sig"
    "$CARGO_TARGET_DIR/release/zenide" --write-update-manifest "$output_dir/$filename" "${ZENIDE_RELEASE_TAG:-auto}" "${ZENIDE_UPDATE_CHANNEL:-stable}"
fi
printf '\nAppImage ready: %s/%s\n' "$output_dir" "$filename"
