# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 31 Dec 2026

Everything since the original extension, "Always On Top Indicator".

### Added

**Pinning**
- A keyboard shortcut, `Super+Ctrl+T`, pins or unpins the focused window. It can be changed, disabled or reset in preferences.
- A top bar button: click or tap to pin or unpin the focused window, middle-click to put it on all workspaces, right-click to open preferences. `Enter` and `Space` work too when the button has keyboard focus. Its icon shows whether the window is pinned and on all workspaces, and dims when there is no window to pin. It can be moved within the top bar or turned off.
- "Show on All Workspaces" (off by default) keeps pinned windows on every workspace. Unpinning a window, or turning this or the extension off, puts it back. Windows you put on all workspaces yourself are left alone.

**Border**
- "Match Window Corners" (on by default) makes each border follow its window's own corners. The Corner Radius setting applies when this is off, or when a window's corners can't be measured.
- Settings for colour, opacity and corner radius.
- On GNOME 47 and newer, the border can use the system accent colour and follows it when it changes.
- Dialogs and utility windows get a border too, not only normal windows.
- Borders hide while the Activities overview is open, and come back as it starts to close.

**Languages**
- British English, Spanish, Brazilian Portuguese, French, Simplified Chinese and Russian. All but the British English are machine translations that no native speaker has reviewed yet.

**GNOME versions**
- Support for GNOME 49, 50 and 51.

### Changed
- The extension is now called "Always On Top+", because it pins windows as well as marking them.
- It has its own UUID, `always-on-top-indicator@ajv99.github.io`, and its own settings, so it installs separately from the original and doesn't bring over that extension's settings.
- The border is now part of its window, so it moves, stacks and animates with it.
- The border is 3 pixels thick by default instead of 1, so it's easier to see. A thickness you've set yourself is kept.
- Thickness is now in whole pixels, from 1 to 10, because GNOME can't draw a fraction of one. A thickness saved with a fraction is rounded.
- The border of a maximized window is drawn inside it, so it stays on the screen.
- Changing any border setting updates the borders already on screen. Before, only the thickness did.
- The code is split into small modules under `shell/`, and each one cleans up after itself.

### Fixed
- The border no longer stays on screen after switching to another workspace.
- The border has the right thickness on HiDPI screens with GNOME 45 to 49.
- The top bar icon is right as soon as the extension is enabled. It used to show a pinned window as unpinned until the focus or the pin changed.
- Closing a pinned window with animations off, or shutting down GNOME Shell, no longer logs errors about objects that are already gone.

### Development
- `make` targets to pack, install and translate the extension.
- A test rig in `tools/test-rig/` runs the extension on GNOME 45 to 51 in containers. See the README.
- GitHub Actions checks the schemas and packs the extension on every push to `master` and pull request, and attaches the package to a release when a `v*` tag is pushed.

## [0.1.0]

### Added
- Initial release: draws a coloured border around windows set to always-on-top.
- Preferences dialog with configurable border thickness (0.25–10.0 px).
