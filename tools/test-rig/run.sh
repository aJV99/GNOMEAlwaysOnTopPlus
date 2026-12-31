#!/usr/bin/env bash
# Test Always On Top+ in a headless GNOME Shell inside rootless Podman.
#
# Usage: tools/test-rig/run.sh [--rebuild] [--animations] [--zip FILE] FEDORA [FEDORA ...]
#   FEDORA     Fedora release to test on: 39=GNOME 45, 40=46, 41=47, 42=48,
#              43=49, 44=50, 45=51, and so on.
#   --zip      Test this zip instead of packing the working tree.
#   --rebuild  Rebuild the image even if localhost/aot-rig:fNN exists.
#   --animations  Run with animations forced on (off by default for steady timings).
#
# Each run's results, logs and screenshots go to ~/.cache/aot-rig/fNN/
# (override the parent with AOT_RIG_OUT). Exits non-zero if any check fails.

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
zip=
rebuild=0
animations=0
versions=()

usage() {
    sed -n '4,12p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
}

while [ $# -gt 0 ]; do
    case $1 in
    --zip) zip=$(realpath "$2"); shift 2 ;;
    --rebuild) rebuild=1; shift ;;
    --animations) animations=1; shift ;;
    -h | --help) usage ;;
    [0-9]*) versions+=("$1"); shift ;;
    *) usage ;;
    esac
done
[ ${#versions[@]} -gt 0 ] || usage

if [ -z "$zip" ]; then
    make -C "$repo" pack >/dev/null
    zip=$repo/always-on-top-indicator@ajv99.github.io.shell-extension.zip
fi

out_root=${AOT_RIG_OUT:-$HOME/.cache/aot-rig}
status=0
summaries=()

for v in "${versions[@]}"; do
    image=localhost/aot-rig:f$v
    if [ "$rebuild" = 1 ] || ! podman image exists "$image"; then
        echo "Building $image"
        podman build --build-arg FEDORA="$v" -t "$image" -f "$here/Containerfile" "$here"
    fi

    run=$out_root/f$v
    rm -rf -- "$run"
    mkdir -p "$run/rig"
    cp -r "$here/in-container.sh" "$here/window.js" "$here/corners.js" "$here/driver" "$run/rig/"
    cp "$zip" "$run/rig/extension.zip"

    echo "Testing on Fedora $v"
    # label=disable: the work directory is not relabelled for SELinux.
    if podman run --rm --init --name "aot-rig-run-f$v" --security-opt label=disable \
        -e AOT_RIG_ANIMATIONS=$animations -v "$run:/work" "$image" bash /work/rig/in-container.sh > "$run/run.log" 2>&1; then
        :
    else
        status=1
    fi
    grep -E '^(PASS|FAIL)' "$run/results.txt" 2>/dev/null | grep '^FAIL' || true
    summaries+=("Fedora $v: $(cat "$run/summary.txt" 2>/dev/null || echo 'no summary, see run.log')")
done

echo
printf '%s\n' "${summaries[@]}"
echo "Logs: $out_root"
exit $status
