#!/usr/bin/env bash
set -Eeuo pipefail
trap 'code=$?; printf "\nZenIDE AppImage build failed (exit %s). Check the error above.\n" "$code" >&2; exit "$code"' ERR

project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
cd -- "$project_root"
output_dir="$project_root/Build"
mkdir -p -- "$output_dir"

if [[ "$(uname -s)" != Linux ]]; then
    printf 'ERROR: Run build.sh on Linux to produce an AppImage. Use build.bat on Windows.\n' >&2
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

printf '[2/5] Checking TypeScript...\n'
npm run typecheck
printf '[3/5] Building the release application...\n'
npm run tauri -- build --no-bundle

printf '[4/5] Packaging the AppImage...\n'
npm run tauri -- bundle --bundles appimage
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
printf '\nAppImage ready: %s/%s\n' "$output_dir" "$filename"
