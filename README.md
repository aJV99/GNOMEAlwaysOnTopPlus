# Always On Top+

A GNOME Shell extension that keeps windows on top of the others and draws a coloured border around them, so you can see which ones are pinned.

It builds on [Always On Top Indicator](https://github.com/perosredo/gnome-always-on-top-indicator) by perosredo, adding a customisable keyboard shortcut, a top bar button and borders that match each window's own corners.

![Calculator pinned on top of the Characters app, with a blue border that follows its rounded corners](screenshots/pinned.png)

*Calculator, pinned on top of a focused window.*

It isn't on extensions.gnome.org yet, so install it from source for now.

## Features

**Pinning**
- Press `Super+Ctrl+T` to pin or unpin the focused window. You can change or disable the shortcut.
- Use the top bar button: click or tap to pin or unpin, middle-click to put the window on all workspaces, right-click to open preferences. With the keyboard, `Enter` or `Space` pins or unpins.
- See from the button's icon whether the focused window is pinned, and whether it's on all workspaces.
- Move the button within the top bar, or turn it off.
- Keep pinned windows on all workspaces automatically, if you like.

![The button's four icons: not pinned, pinned, on all workspaces, and pinned on all workspaces](screenshots/button.png)

**Border**
- Follows each window's own corners, or uses a fixed radius you set.
- Uses the GNOME accent colour (GNOME 47 and newer) or a colour you pick.
- Has adjustable thickness and opacity.
- Goes inside a maximized window, where a border around it would be off the screen.

Everything can be changed in the preferences window:

![The preferences window, pinned, with the settings for the border above the ones for pinning](screenshots/preferences.png)

## Requirements

- GNOME Shell 45 to 51
- Wayland, or X11 on GNOME 45 to 49

## Installation

```bash
git clone https://github.com/aJV99/GNOMEAlwaysOnTopPlus.git
cd GNOMEAlwaysOnTopPlus
make install
```

Log out and back in, then turn it on in the **Extensions** app or with:

```bash
gnome-extensions enable always-on-top-indicator@ajv99.github.io
```

To remove it, run `make uninstall`.

## Development

| File | What it does |
|---|---|
| `extension.js` | Starts and stops everything, and registers the shortcut |
| `prefs.js` | The preferences window |
| `shell/windowTracker.js` | Keeps track of the open windows |
| `shell/trackedWindow.js` | One window's pin, all-workspaces state and border |
| `shell/windowBorder.js` | Draws one border and keeps it in place |
| `shell/windowCorners.js` | Measures a window's corners |
| `shell/borderStyle.js` | Turns the settings into the border's style |
| `shell/panelButton.js` | The top bar button |

`make help` lists the build targets. `make pack` creates the package to upload.

### Testing

`tools/test-rig/run.sh` runs the extension in a headless GNOME Shell inside rootless Podman. Pass the Fedora releases to test on: 39 has GNOME 45, and so on up to 45, which has GNOME 51.

```bash
tools/test-rig/run.sh 45                       # GNOME 51
tools/test-rig/run.sh 39 40 41 42 43 44 45     # GNOME 45 to 51
tools/test-rig/run.sh --animations 45          # with animations on
tools/test-rig/run.sh --zip some.zip 45        # a package you already have
```

It needs Podman, `make` and `gnome-extensions`. The first run on each release builds an image of 1 to 3 GB, which you can remove later with `podman rmi localhost/aot-rig:fNN`.

Each run uses the extension as a person would, with a keyboard, a pointer and a touchscreen, on one monitor, on two, and at 200%. It checks the windows, borders, top bar button and settings, and that everything is cleaned up when the extension is disabled. Any error or warning from the extension in the logs also fails the run. Results, logs and screenshots go to `~/.cache/aot-rig/fNN/`.

The rig can't show how things look on a real screen, so check animations, fractional scaling and X11 sessions on a desktop.

### Translating

The translations other than British English were made by machine and follow GNOME's own terms, but no native speaker has reviewed them. Corrections are welcome.

To start a new language, German for example, create its file and translate the `msgstr` lines:

```bash
msginit --locale=de.UTF-8 --input=po/always-on-top-indicator@ajv99.github.io.pot --output=po/de.po
```

`make install` and `make pack` include every `po/*.po` file. After changing any text in the code, run `make update-po`.

## Credits

A fork of [Always On Top Indicator](https://github.com/perosredo/gnome-always-on-top-indicator) by perosredo, maintained by [@aJV99](https://github.com/aJV99). Its author says the original was developed by Claude under their direction, and I've used AI heavily for this fork too.

## License

GPL-3.0. See [LICENSE](LICENSE).
