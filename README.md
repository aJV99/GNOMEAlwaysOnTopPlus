# Always On Top+

GNOME Shell extension that pins windows always-on-top and draws a coloured border around them.

> Maintained fork of [perosredo/gnome-always-on-top-indicator](https://github.com/perosredo/gnome-always-on-top-indicator). Not yet published on extensions.gnome.org; install from source (below).

## Features

- Visible border on any window you set to always-on-top
- `Super+Ctrl+T` pins or unpins the focused window; rebind or disable it in preferences
- Top bar button (optional): click pins or unpins the focused window, middle-click toggles all workspaces, right-click opens preferences
- The button's icon shows whether the focused window is pinned and whether it is on all workspaces
- Choose which part of the top bar the button sits in, and its order there
- Optionally keep pinned windows on all workspaces automatically
- Border colour follows the GNOME accent colour (GNOME 47+), or pick your own
- Border follows each window's own corners, or a fixed radius (0–20 px) you set
- Configurable thickness (0.25–10 px) and opacity
- Everything lives in the preferences dialog — no config files to touch

## Installation

### From source

```bash
git clone https://github.com/aJV99/GNOMEAlwaysOnTopPlus.git
cd GNOMEAlwaysOnTopPlus
make install
```

Log out and back in (Wayland), then enable the extension:

```bash
gnome-extensions enable always-on-top-indicator@ajv99.github.io
```

…or toggle it on in the **Extensions** app.

### Uninstall

```bash
make uninstall
```

## Requirements

- GNOME Shell 45–51
- Wayland (X11 also works on GNOME 45–49; GNOME 50 and 51 are Wayland-only)

## Roadmap

This fork is actively adopting the upstream project, fixing known bugs, and targeting a new release on extensions.gnome.org. Progress is tracked in [CHANGELOG.md](CHANGELOG.md).

### Phase 0 — Housekeeping ✅
- `.gitignore`, `LICENSE`, `CHANGELOG.md`, `Makefile`
- Untrack generated build artifacts

### Phase 1 — Correctness fixes ✅
- Stop borders from leaking across workspaces
- Collapse duplicate per-window bookkeeping
- Allow dialog and utility windows, not only normal ones
- Remove unused imports and misleading identifiers

### Phase 2 — Features ✅
- Real GNOME accent-color integration (GNOME 47+)
- Configurable colour, opacity, and corner radius, with borders that match each window's own corners
- Reparent the border onto the window actor so it tracks and animates with its window
- Move inline styles into a proper stylesheet

### Phase 3 — Bundled default keybinding ✅
- Ship `Super+Ctrl+T` as a default always-on-top shortcut so non-technical users don't need to run `gsettings` manually
- Rebindable from the preferences page

### Phase 4 — Internationalisation ✅
- `po/` scaffolding and translator-friendly build targets

### Phase 5 — CI and release pipeline ✅
- GitHub Actions: pack the extension, validate schemas, attach the artifact on tagged releases

### Phase 6 — GNOME Extensions submission
- New UUID owned by this fork ✅
- Submit to extensions.gnome.org

## Development

Originally developed by Claude with micromanagement from PS. Fork now maintained by [@aJV99](https://github.com/aJV99).

Build targets:

```bash
make schemas    # compile GSettings schemas
make pot        # regenerate the translation template in po/
make update-po  # merge the template into every po/*.po
make pack       # produce a .shell-extension.zip
make install    # install for the current user
make uninstall  # remove for the current user
make clean      # remove build artifacts
```

### Testing

`tools/test-rig/run.sh` runs the extension in a headless GNOME Shell inside rootless Podman, one Fedora release at a time. Fedora 39 has GNOME 45, Fedora 40 has GNOME 46, and so on up to Fedora 45 with GNOME 51. The script packs the working tree with `make pack`, builds a `localhost/aot-rig:fNN` image from `tools/test-rig/Containerfile` if it doesn't exist yet, installs the zip in a container and tests it there. The host needs Podman, `make` and `gnome-extensions`.

```bash
tools/test-rig/run.sh 45                       # GNOME 51
tools/test-rig/run.sh 39 40 41 42 43 44 45     # GNOME 45 to 51
tools/test-rig/run.sh --zip some.zip 45        # test a zip you already have
tools/test-rig/run.sh --animations 43          # with animations forced on
```

Each run enables the extension with `gnome-extensions enable`, opens two GTK 4 windows and checks the shortcut, the border and its settings, the top bar button's clicks, icons and placement, workspace switches, the overview, minimising, the all-workspaces option and the preferences window. It then disables and re-enables the extension and checks that it cleans up after itself and comes back, and opens windows with known corner radii to check that the border matches them. Any error or warning in the logs that mentions the extension fails the run, including ones logged while the shell shuts down. Results, logs and three screenshots go to `~/.cache/aot-rig/fNN/`, and the script exits non-zero if anything failed.

The rig can't show how the border looks while a window animates, on a real GPU, on HiDPI or multiple monitors, or in an X11 session, so those still need a look on a desktop.

The images take 1–3 GB each. Remove them with `podman rmi localhost/aot-rig:fNN` when you're done; the script rebuilds any that are missing.

### Translating

Available: British English, Spanish, Brazilian Portuguese, French, Simplified Chinese and Russian. The non-English ones are machine translations that follow GNOME's own terminology and have not been reviewed by native speakers — corrections are welcome.

Start a new language from the template (German shown), then translate the `msgstr` lines:

```bash
msginit --locale=de.UTF-8 \
    --input=po/always-on-top-indicator@ajv99.github.io.pot --output=po/de.po
```

`make install` and `make pack` compile every `po/*.po` automatically. After changing strings in the source, run `make update-po`.

## License

GPL-3.0 — see [LICENSE](LICENSE).
