#!/usr/bin/env bash
# Runs inside an aot-rig container; started by run.sh, which mounts the work
# directory at /work with the packed extension at /work/rig/extension.zip.
#
# It starts GNOME Shell headless on a virtual monitor, installs the extension
# and the test driver, opens two GTK 4 windows, then enables, exercises,
# disables and re-enables the extension. Last, it opens windows with known
# corners for the border to match. Results go to /work/results.txt,
# the shell's log to /work/shell.log, and a one-line summary to
# /work/summary.txt.

set -uo pipefail

W=/work
UUID=always-on-top-indicator@ajv99.github.io
DRIVER=aot-rig-driver@ajv99.github.io
EXT_DIR=$HOME/.local/share/gnome-shell/extensions

if [ "${1:-}" != --session ]; then
    exec > >(tee -a "$W/container.log") 2>&1
    # GNOME Shell needs a system bus. With no logind in the container, remove
    # the empty seats directory so the shell falls back to its dummy login
    # manager instead of failing to reach systemd.
    rm -rf /run/systemd/seats
    mkdir -p /run/dbus
    dbus-daemon --system --fork --nopidfile
    # Xwayland on GNOME 45 refuses to start unless this is writable.
    mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix
    export XDG_RUNTIME_DIR=/tmp/xdg
    mkdir -p "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
    # Not exec: timeout misbehaves as the container's PID 1 on Fedora 44+.
    timeout 900 dbus-run-session -- bash "$0" --session
    exit
fi

: > "$W/results.txt"

record() { # PASS|FAIL name [detail]
    printf '%s [shell] %s%s\n' "$1" "$2" "${3:+ -- $3}" >> "$W/results.txt"
}

ext_state() {
    gnome-extensions info "$1" 2>> "$W/gnome-extensions-info.log" | sed -n 's/^ *State: *//p'
}

# Leaves the last reply in $state.
wait_state() { # uuid regex seconds
    local i
    for ((i = 0; i < $3 * 4; i++)); do
        state=$(ext_state "$1")
        [[ $state =~ $2 ]] && return 0
        sleep 0.25
    done
    return 1
}

driver() {
    local out
    out=$(gdbus call --session --timeout 300 --dest org.aotrig.Driver \
        --object-path /org/aotrig/Driver --method org.aotrig.Driver.Run "$1" 2>&1)
    echo "driver $1: $out"
    [[ $out == *"pass="* ]] || record FAIL "driver step $1 ran" "$out"
}

# Scan the logs only after the shell has shut down, so errors raised while it
# tears the extension down are caught too.
scan_logs() {
    # The session log holds the preferences window's output. Blocks that
    # mention the extension fail the run; others are listed for information.
    awk -v uuid="$UUID" -v other="$W/other-log-errors.txt" '
        function flush() {
            if (block == "") return
            ours = index(block, uuid) || index(block, "always-on-top-indicator") || index(block, "Always On Top+:")
            # The corners step makes one read fail to see what the border does.
            if (ours && !index(block, "made to fail by the test rig")) { print block; found++ }
            else print block "\n" >> other
            block = ""
        }
        FNR == 1 { flush() }
        /JS ERROR|JS WARNING|Gjs-CRITICAL|Gjs-WARNING|ImportError|SyntaxError|TypeError|ReferenceError|-CRITICAL \*\*|-WARNING \*\*/ {
            flush(); block = $0; next
        }
        # A block carries on through its stack trace and stops at anything else.
        block != "" && /^([[:space:]]+[^[:space:]]|#[0-9]|== Stack|Stack trace|[^ ]*@(resource|file):)/ {
            block = block "\n" $0; next
        }
        { flush() }
        END { flush(); exit found > 0 }
    ' "$W/shell.log" "$W/container.log" > "$W/extension-log-errors.txt"
    if [ -s "$W/extension-log-errors.txt" ]; then
        record FAIL "no errors or warnings from the extension in the logs" "see extension-log-errors.txt"
    else
        record PASS "no errors or warnings from the extension in the logs"
    fi
}

finish() {
    local pass fail
    # Stop the shell and the windows together, as at logout, with window 1
    # still pinned, so focus changes and window closes reach the extension
    # while the shell is tearing the top bar down.
    if [ -n "$SHELL_PID" ]; then
        kill "${WINDOW_PIDS[@]}" "$SHELL_PID" 2>/dev/null
        wait "$SHELL_PID" 2>/dev/null
        sleep 1
        scan_logs
    fi
    kill "${WINDOW_PIDS[@]}" 2>/dev/null
    pass=$(grep -c '^PASS' "$W/results.txt")
    fail=$(grep -c '^FAIL' "$W/results.txt")
    echo "$VERSION: $pass passed, $fail failed" > "$W/summary.txt"
    cat "$W/results.txt"
    cat "$W/summary.txt"
    [ "$fail" -eq 0 ]
    exit
}

VERSION=$(gnome-shell --version)
WINDOW_PIDS=()
SHELL_PID=

# Install the extension under test from its zip, as a user would, and the
# driver beside it. Only the driver starts enabled; the extension is enabled
# through gnome-extensions below.
gnome-extensions install --force "$W/rig/extension.zip" ||
    { record FAIL "gnome-extensions install accepts the zip"; finish; }
record PASS "gnome-extensions install accepts the zip"
mkdir -p "$EXT_DIR"
cp -r "$W/rig/driver" "$EXT_DIR/$DRIVER"
gsettings set org.gnome.shell enabled-extensions "['$DRIVER']"
gsettings set org.gnome.shell disable-user-extensions false
# The virtual pointer starts in the top-left corner; keep its first move from
# opening the overview through the hot corner.
gsettings set org.gnome.desktop.interface enable-hot-corners false
# GNOME's own session keeps workspaces to the primary monitor, but that default
# doesn't reach a shell started like this.
gsettings set org.gnome.mutter workspaces-only-on-primary true
# The second monitor is large enough to be used at 200%.
flags=(--headless --virtual-monitor 1280x800 --virtual-monitor 2560x1600)
gnome-shell --help 2>&1 | grep -q -- '--wayland ' && flags+=(--wayland)
# Animations are off by default to keep timings steady. With AOT_RIG_ANIMATIONS=1
# they are forced on, since the shell turns them off without a GPU.
if [ "${AOT_RIG_ANIMATIONS:-0}" = 1 ]; then
    gnome-shell --help 2>&1 | grep -q -- '--force-animations' && flags+=(--force-animations)
else
    gsettings set org.gnome.desktop.interface enable-animations false
fi
export AOT_RIG_OUT=$W
gnome-shell "${flags[@]}" > "$W/shell.log" 2>&1 &
SHELL_PID=$!

for ((i = 0; i < 120; i++)); do
    gdbus introspect --session --dest org.aotrig.Driver --object-path /org/aotrig/Driver >/dev/null 2>&1 && break
    sleep 0.5
done
if ! gdbus introspect --session --dest org.aotrig.Driver --object-path /org/aotrig/Driver >/dev/null 2>&1; then
    record FAIL "GNOME Shell starts headless with the test driver" "see shell.log"
    finish
fi
record PASS "GNOME Shell starts headless ($VERSION, flags: ${flags[*]})"

# Let services the shell starts and windows it opens find the display.
gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
    --method org.freedesktop.DBus.UpdateActivationEnvironment \
    "{'WAYLAND_DISPLAY': 'wayland-0', 'XDG_RUNTIME_DIR': '$XDG_RUNTIME_DIR', 'GDK_BACKEND': 'wayland', 'GSK_RENDERER': 'cairo'}" >/dev/null

state=$(ext_state "$UUID")
if [[ $state != ACTIVE && $state != ENABLED ]]; then
    record PASS "extension is installed and not yet enabled (State: $state)"
else
    record FAIL "extension is installed and not yet enabled" "State: $state"
fi

gnome-extensions enable "$UUID"
if wait_state "$UUID" '^(ACTIVE|ENABLED)$' 10; then
    record PASS "gnome-extensions enable: State is $(ext_state "$UUID")"
else
    record FAIL "gnome-extensions enable: State is ACTIVE" "State: $(ext_state "$UUID")"
    finish
fi

export WAYLAND_DISPLAY=wayland-0 GDK_BACKEND=wayland GSK_RENDERER=cairo
for n in 2 1; do
    gjs -m "$W/rig/window.js" "AOT Rig Window $n" >> "$W/windows.log" 2>&1 &
    WINDOW_PIDS+=($!)
    sleep 1
done

driver enabled

gnome-extensions disable "$UUID"
if wait_state "$UUID" '^(INACTIVE|DISABLED)$' 10; then
    record PASS "gnome-extensions disable: State is $(ext_state "$UUID")"
else
    record FAIL "gnome-extensions disable: State is INACTIVE" "State: $(ext_state "$UUID")"
fi
driver disabled

gnome-extensions enable "$UUID"
if wait_state "$UUID" '^(ACTIVE|ENABLED)$' 10; then
    record PASS "gnome-extensions enable again: State is $(ext_state "$UUID")"
else
    record FAIL "gnome-extensions enable again: State is ACTIVE" "State: $(ext_state "$UUID")"
fi
driver reenabled

gjs -m "$W/rig/corners.js" square round uneven seethrough huge >> "$W/windows.log" 2>&1 &
WINDOW_PIDS+=($!)
driver corners
driver monitors
driver hidpi

if wait_state "$UUID" '^(ACTIVE|ENABLED)$' 10; then
    record PASS "gnome-extensions info at the end: State is $state"
else
    record FAIL "gnome-extensions info at the end: State is ACTIVE" "State: $state"
fi

finish
