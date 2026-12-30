// Test driver for Always On Top+. Only used by tools/test-rig; never packed.
//
// It runs inside the headless GNOME Shell next to the extension under test
// and exposes one D-Bus method, org.aotrig.Driver.Run(step). Each step
// drives the extension with synthetic keyboard and pointer input or with
// settings changes, checks what happened, and appends PASS/FAIL lines to
// $AOT_RIG_OUT/results.txt.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

const AOT_UUID = 'always-on-top-indicator@ajv99.github.io';
const AOT_SCHEMA = 'org.gnome.shell.extensions.always-on-top-indicator-maintained';
const BORDER_NAME = 'always-on-top-indicator-border';
const WINDOW_1 = 'AOT Rig Window 1';
const WINDOW_2 = 'AOT Rig Window 2';
const PREFS_TITLE = 'Always On Top+';

// libadwaita accent colours, as the extension maps them.
const ACCENT_RGB = {blue: '53, 132, 228', green: '58, 148, 74'};
const FALLBACK_RGB = '189, 147, 249';

const ACTIVE = ExtensionState.ACTIVE ?? ExtensionState.ENABLED;
const INACTIVE = ExtensionState.INACTIVE ?? ExtensionState.DISABLED;

const IFACE = `<node>
  <interface name="org.aotrig.Driver">
    <method name="Run">
      <arg type="s" direction="in" name="step"/>
      <arg type="s" direction="out" name="summary"/>
    </method>
  </interface>
</node>`;

const sleep = ms => new Promise(resolve => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    });
});

async function waitFor(condition, timeoutMs = 5000) {
    const end = GLib.get_monotonic_time() + timeoutMs * 1000;
    while (GLib.get_monotonic_time() < end) {
        try {
            if (condition())
                return true;
        } catch (_e) {
            // keep polling
        }
        await sleep(50);
    }
    try {
        return !!condition();
    } catch (_e) {
        return false;
    }
}

export default class AotRigDriver extends Extension {
    enable() {
        // GNOME 51 dropped Clutter.get_default_backend(); there the Clutter
        // backend comes from the stage's context instead.
        const backend = global.stage.get_context?.()?.get_backend() ??
            Clutter.get_default_backend();
        const seat = backend.get_default_seat();
        this._keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        this._pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        this._out = GLib.getenv('AOT_RIG_OUT') ?? GLib.get_tmp_dir();

        // Note who opens the overview, since the tests only expect it when
        // they open it themselves.
        this._overviewId = Main.overview.connect('showing', () => {
            const line = `INFO overview showing at ${GLib.get_monotonic_time()}: ${new Error().stack.split('\n').slice(1, 8).join(' < ')}\n`;
            const stream = Gio.File.new_for_path(`${this._out}/results.txt`)
                .append_to(Gio.FileCreateFlags.NONE, null);
            stream.write_all(new TextEncoder().encode(line), null);
            stream.close(null);
        });

        // Export last, so a driver that failed to set up never answers.
        this._dbus = Gio.DBusExportedObject.wrapJSObject(IFACE, this);
        this._dbus.export(Gio.DBus.session, '/org/aotrig/Driver');
        this._nameId = Gio.bus_own_name_on_connection(Gio.DBus.session,
            'org.aotrig.Driver', Gio.BusNameOwnerFlags.NONE, null, null);
    }

    disable() {
        Main.overview.disconnect(this._overviewId);
        Gio.bus_unown_name(this._nameId);
        this._dbus.unexport();
        this._dbus = null;
        this._keyboard = null;
        this._pointer = null;
    }

    RunAsync([step], invocation) {
        this._run(step).then(summary => {
            invocation.return_value(new GLib.Variant('(s)', [summary]));
        }).catch(e => {
            this._record(false, `${step}: driver threw`, `${e}\n${e.stack}`);
            invocation.return_value(new GLib.Variant('(s)', [`error ${e}`]));
        });
    }

    async _run(step) {
        this._pass = 0;
        this._fail = 0;
        this._step = step;
        switch (step) {
        case 'enabled':
            await this._stepEnabled();
            break;
        case 'disabled':
            await this._stepDisabled();
            break;
        case 'reenabled':
            await this._stepReenabled();
            break;
        case 'corners':
            await this._stepCorners();
            break;
        default:
            this._record(false, `unknown step ${step}`);
        }
        return `pass=${this._pass} fail=${this._fail}`;
    }

    // ---- recording --------------------------------------------------------

    _record(ok, name, detail = '') {
        if (ok)
            this._pass++;
        else
            this._fail++;
        const line = `${ok ? 'PASS' : 'FAIL'} [${this._step}] ${name}${detail ? ` -- ${detail}` : ''}\n`;
        const file = Gio.File.new_for_path(`${this._out}/results.txt`);
        const stream = file.append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(line), null);
        stream.close(null);
    }

    _check(ok, name, detail = '') {
        this._record(!!ok, name, ok ? '' : detail);
        return !!ok;
    }

    // ---- helpers ----------------------------------------------------------

    _ext() {
        return Main.extensionManager.lookup(AOT_UUID);
    }

    _settings() {
        if (!this._aotSettings) {
            const dir = this._ext().dir.get_child('schemas').get_path();
            const source = Gio.SettingsSchemaSource.new_from_directory(dir,
                Gio.SettingsSchemaSource.get_default(), false);
            this._aotSettings = new Gio.Settings({
                settings_schema: source.lookup(AOT_SCHEMA, false),
            });
        }
        return this._aotSettings;
    }

    _iface() {
        const schema = Gio.SettingsSchemaSource.get_default()
            .lookup('org.gnome.desktop.interface', true);
        if (!schema?.has_key('accent-color'))
            return null;
        return new Gio.Settings({settings_schema: schema});
    }

    _window(title) {
        return global.get_window_actors()
            .map(a => a.meta_window)
            .find(w => w?.get_title() === title) ?? null;
    }

    _border(win) {
        const actor = win?.get_compositor_private();
        return actor?.get_children().find(c => c.get_name() === BORDER_NAME) ?? null;
    }

    _allBorders() {
        return global.get_window_actors()
            .flatMap(a => a.get_children())
            .filter(c => c.get_name() === BORDER_NAME);
    }

    // One line of state for failure details: what the border depends on.
    _diag(win) {
        const wm = global.workspace_manager;
        return [
            `overviewVisible=${Main.overview.visible}`,
            `animating=${Main.overview.animationInProgress}`,
            `activeWs=${wm.get_active_workspace_index()}`,
            `winWs=${win.get_workspace()?.index()}`,
            `allWs=${win.on_all_workspaces}`,
            `above=${win.is_above()}`,
            `minimized=${win.minimized}`,
            `actor=${!!win.get_compositor_private()}`,
            `focus=${global.display.focus_window?.get_title()}`,
            `modal=${Main.modalCount}`,
            `actionMode=${Main.actionMode}`,
        ].join(' ');
    }

    _button() {
        return Main.panel.statusArea[AOT_UUID] ?? null;
    }

    _icon() {
        const button = this._button();
        if (!button)
            return null;
        const queue = [...button.get_children()];
        while (queue.length) {
            const child = queue.shift();
            if (child instanceof St.Icon)
                return child;
            queue.push(...child.get_children());
        }
        return null;
    }

    _iconName() {
        const icon = this._icon();
        const file = icon?.gicon?.get_file?.();
        return file ? file.get_basename().replace('-symbolic.svg', '') : null;
    }

    // With animations on, let a workspace switch or minimise animation end
    // before the next step; starting another one mid-way can leave the shell
    // on a different workspace than the test expects.
    async _settle() {
        if (St.Settings.get().enable_animations)
            await sleep(1500);
    }

    // Checks a condition once it has had a moment to come true, with the
    // window's state in the failure detail.
    async _expect(win, condition, name) {
        return this._check(await waitFor(condition, 3000), name, this._diag(win));
    }

    async _focus(win) {
        win.activate(global.get_current_time());
        return waitFor(() => global.display.focus_window === win);
    }

    async _keys(...keyvals) {
        const t = () => GLib.get_monotonic_time();
        for (const k of keyvals) {
            this._keyboard.notify_keyval(t(), k, Clutter.KeyState.PRESSED);
            await sleep(20);
        }
        for (const k of [...keyvals].reverse()) {
            this._keyboard.notify_keyval(t(), k, Clutter.KeyState.RELEASED);
            await sleep(20);
        }
        await sleep(150);
    }

    _shortcut() {
        return this._keys(Clutter.KEY_Super_L, Clutter.KEY_Control_L, Clutter.KEY_t);
    }

    async _click(actor, button) {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        const t = () => GLib.get_monotonic_time();
        // Move first and let the shell see the pointer over the button; a
        // press sent straight after the first motion can land on the old spot.
        this._pointer.notify_absolute_motion(t(), x + w / 2 - 1, y + h / 2);
        await sleep(150);
        this._pointer.notify_absolute_motion(t(), x + w / 2, y + h / 2);
        await sleep(150);
        this._pointer.notify_button(t(), button, Clutter.ButtonState.PRESSED);
        await sleep(30);
        this._pointer.notify_button(t(), button, Clutter.ButtonState.RELEASED);
        await sleep(200);
    }

    _expectedRgb() {
        const iface = this._iface();
        if (iface && this._settings().get_boolean('use-accent-color'))
            return ACCENT_RGB[iface.get_string('accent-color')] ?? null;
        return FALLBACK_RGB;
    }

    _borderMatchesFrame(win, width) {
        const border = this._border(win);
        const frame = win.get_frame_rect();
        const buffer = win.get_buffer_rect();
        const [x, y] = border.get_position();
        const [w, h] = border.get_size();
        return Math.abs(x - (frame.x - buffer.x - width)) < 1 &&
            Math.abs(y - (frame.y - buffer.y - width)) < 1 &&
            Math.abs(w - (frame.width + 2 * width)) < 1 &&
            Math.abs(h - (frame.height + 2 * width)) < 1;
    }

    // Top left, top right, bottom right, bottom left, as in CSS.
    _borderRadii(win) {
        const node = this._border(win).get_theme_node();
        return [St.Corner.TOPLEFT, St.Corner.TOPRIGHT, St.Corner.BOTTOMRIGHT, St.Corner.BOTTOMLEFT]
            .map(corner => node.get_border_radius(corner));
    }

    async _checkRadii(win, expected, name) {
        const ok = await waitFor(() => this._borderRadii(win)
            .every((radius, i) => Math.abs(radius - expected[i]) <= 1));
        this._record(ok, name, `radii=${this._borderRadii(win)} expected=${expected}${ok ? '' : ` ${this._diag(win)}`}`);
    }

    // Holds back the results of the next corner measurement, which reads four
    // corners, so a check can do something while it is still running.
    _delayNextMeasurement(ms) {
        const read = Shell.Screenshot.composite_to_stream;
        let left = 4;
        Shell.Screenshot.composite_to_stream = async (...args) => {
            if (--left === 0)
                Shell.Screenshot.composite_to_stream = read;
            const pixbuf = await read.apply(Shell.Screenshot, args);
            await sleep(ms);
            return pixbuf;
        };
    }

    // Opens a round window and pins it the first time it gets a size, which is
    // the last sign of it before it draws.
    _openPinned() {
        return new Promise(resolve => {
            const createdId = global.display.connect('window-created', (_display, win) => {
                global.display.disconnect(createdId);
                const sizeId = win.connect('size-changed', () => {
                    win.disconnect(sizeId);
                    const drawn = !!win.get_compositor_private().get_texture()?.get_texture();
                    win.make_above();
                    resolve([win, drawn]);
                });
            });
            const launcher = new Gio.SubprocessLauncher();
            launcher.setenv('GSK_RENDERER', 'cairo', true);
            launcher.spawnv(['gjs', '-m', `${this._out}/rig/corners.js`, 'early']);
        });
    }

    async _screenshot(name) {
        try {
            const path = `${this._out}/${name}.png`;
            const stream = Gio.File.new_for_path(path)
                .replace(null, false, Gio.FileCreateFlags.NONE, null);
            const shooter = new Shell.Screenshot();
            await new Promise((resolve, reject) => {
                shooter.screenshot(false, stream, (obj, res) => {
                    try {
                        obj.screenshot_finish(res);
                        resolve();
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            stream.close(null);
            this._record(true, `screenshot saved to ${name}.png (check by eye)`);
        } catch (e) {
            // A screenshot is a convenience for checking by eye, not a test.
            this._record(true, `screenshot not available here (${e.message})`);
        }
    }

    // ---- steps ------------------------------------------------------------

    async _setup() {
        if (Main.overview.visible) {
            Main.overview.hide();
            await waitFor(() => !Main.overview.visible && !Main.overview.animationInProgress);
        }
        const ok = await waitFor(() => this._window(WINDOW_1) && this._window(WINDOW_2), 20000);
        if (!this._check(ok, 'both GTK 4 test windows are mapped'))
            return null;
        const w1 = this._window(WINDOW_1);
        const w2 = this._window(WINDOW_2);
        this._check(await this._focus(w1), 'window 1 takes focus');
        return {w1, w2};
    }

    async _stepEnabled() {
        const ext = this._ext();
        this._check(ext?.state === ACTIVE, 'extension state is ACTIVE in the shell',
            `state=${ext?.state} error=${ext?.error}`);
        this._check(!ext?.error, 'extension reports no error', `${ext?.error}`);

        const wins = await this._setup();
        if (!wins)
            return;
        const {w1, w2} = wins;
        const settings = this._settings();
        // This step checks the fixed radius; the corners step checks matching.
        settings.set_boolean('match-window-corners', false);

        // Initial state.
        this._check(!w1.is_above() && !this._border(w1), 'unpinned window has no border');
        this._check(this._button(), 'top bar button is present');
        this._check(this._button()?.get_parent()?.get_parent() === Main.panel._rightBox,
            'button sits in the right section by default');
        this._check(this._iconName() === 'pin-off', 'icon is the outline pin', `${this._iconName()}`);
        this._check(this._icon()?.opacity === 255, 'icon is not dimmed while a window is focused',
            `${this._icon()?.opacity}`);

        // Shortcut pins.
        await this._shortcut();
        await this._expect(w1, () => w1.is_above(), 'Super+Ctrl+T pins the focused window');
        this._check(await waitFor(() => this._border(w1)), 'pinned window gets a border');
        const rgb = this._expectedRgb();
        const style = this._border(w1)?.get_style() ?? '';
        this._check(rgb && style.includes(`rgba(${rgb}, 1)`),
            `border colour is rgba(${rgb}, 1) (${this._iface() ? 'accent colour, GNOME 47+' : 'fallback colour, GNOME 45/46'})`,
            style);
        this._check(style.includes('border: 1px') && style.includes('border-radius: 16px'),
            'border uses the default 1 px width and 16 px radius', style);
        this._check(this._borderMatchesFrame(w1, 1), 'border hugs the window frame',
            `border=${this._border(w1)?.get_size()} frame=${w1.get_frame_rect().width}x${w1.get_frame_rect().height}`);
        this._check(this._border(w1)?.reactive === false, 'border does not take input');
        this._check(this._iconName() === 'pin-on', 'icon switches to the filled pin', `${this._iconName()}`);
        this._check(!this._border(w2), 'the other window has no border');

        // Icon follows focus.
        await this._focus(w2);
        this._check(await waitFor(() => this._iconName() === 'pin-off'),
            'icon shows the outline pin when an unpinned window is focused', `${this._iconName()}`);
        this._check(this._border(w1), 'pinned window keeps its border when it loses focus');
        await this._focus(w1);
        this._check(await waitFor(() => this._iconName() === 'pin-on'),
            'icon shows the filled pin when the pinned window is focused again', `${this._iconName()}`);

        // Settings apply live.
        settings.set_double('border-thickness', 3);
        this._check(await waitFor(() => this._border(w1)?.get_style().includes('border: 3px')),
            'thickness change restyles the border', this._border(w1)?.get_style());
        this._check(await waitFor(() => this._borderMatchesFrame(w1, 3)), 'border geometry follows the new thickness');
        settings.set_double('border-opacity', 0.5);
        this._check(await waitFor(() => this._border(w1)?.get_style().includes(', 0.5)')),
            'opacity change restyles the border', this._border(w1)?.get_style());
        settings.set_double('corner-radius', 4);
        this._check(await waitFor(() => this._border(w1)?.get_style().includes('border-radius: 4px')),
            'corner radius change restyles the border', this._border(w1)?.get_style());
        settings.set_boolean('use-accent-color', false);
        settings.set_string('border-color', '#ff0000');
        this._check(await waitFor(() => this._border(w1)?.get_style().includes('rgba(255, 0, 0, 0.5)')),
            'custom colour applies when the accent colour is off', this._border(w1)?.get_style());
        const iface = this._iface();
        if (iface) {
            settings.set_boolean('use-accent-color', true);
            iface.set_string('accent-color', 'green');
            this._check(await waitFor(() => this._border(w1)?.get_style().includes(`rgba(${ACCENT_RGB.green}, 0.5)`)),
                'border follows a change of the desktop accent colour', this._border(w1)?.get_style());
            iface.reset('accent-color');
        } else {
            this._record(true, 'accent colour follow skipped: this GNOME has no accent-color key');
        }
        for (const key of ['border-thickness', 'border-opacity', 'corner-radius', 'use-accent-color', 'border-color'])
            settings.reset(key);
        this._check(await waitFor(() => this._border(w1)?.get_style().includes('border: 1px')),
            'border returns to the defaults after a reset');

        const before = w1.get_frame_rect();
        w1.move_resize_frame(true, before.x + 40, before.y + 30, before.width + 60, before.height + 50);
        const resized = await waitFor(() => w1.get_frame_rect().width === before.width + 60);
        this._check(resized && await waitFor(() => this._borderMatchesFrame(w1, 1)),
            'border follows the window when it is moved and resized', `resized=${resized} ${this._diag(w1)}`);

        // Start from red: the default border colour is also the fallback, so
        // without this the check would pass whatever the extension did.
        settings.set_boolean('use-accent-color', false);
        settings.set_string('border-color', '#ff0000');
        await waitFor(() => this._border(w1)?.get_style().includes('rgba(255, 0, 0, 1)'));
        settings.set_string('border-color', 'not-a-colour');
        this._check(await waitFor(() => this._border(w1)?.get_style().includes(`rgba(${FALLBACK_RGB}, 1)`)),
            'a malformed border colour falls back to the default', this._border(w1)?.get_style());
        settings.reset('border-color');
        settings.reset('use-accent-color');

        const buttonIndex = () => Main.panel._rightBox.get_children().indexOf(this._button()?.container);
        settings.set_int('panel-button-index', 1);
        this._check(await waitFor(() => buttonIndex() === 1),
            'order setting moves the button within its section', `${buttonIndex()}`);
        settings.reset('panel-button-index');
        this._check(await waitFor(() => buttonIndex() === 0),
            'resetting the order puts the button first again', `${buttonIndex()}`);

        // Workspaces, overview and minimise hide the border.
        const wm = global.workspace_manager;
        if (wm.n_workspaces < 2)
            wm.append_new_workspace(false, global.get_current_time());
        wm.get_workspace_by_index(1).activate(global.get_current_time());
        this._check(await waitFor(() => !this._border(w1)),
            'border hides after switching to another workspace');
        await this._settle();
        wm.get_workspace_by_index(0).activate(global.get_current_time());
        this._check(await waitFor(() => this._border(w1)), 'border returns on the window\'s workspace');
        await this._settle();

        w1.change_workspace_by_index(1, false);
        this._check(await waitFor(() => !this._border(w1)),
            'border hides when its window moves to another workspace', this._diag(w1));
        await this._settle();
        w1.change_workspace_by_index(0, false);
        this._check(await waitFor(() => this._border(w1)), 'border returns when its window moves back',
            this._diag(w1));
        await this._settle();
        await this._focus(w1);

        // Let each overview animation finish before the next call: a hide()
        // sent while the overview is still opening can be dropped.
        Main.overview.show();
        await waitFor(() => Main.overview.visible && !Main.overview.animationInProgress, 15000);
        this._check(await waitFor(() => !this._border(w1)), 'border hides while the overview is open',
            this._diag(w1));
        Main.overview.hide();
        await waitFor(() => !Main.overview.visible && !Main.overview.animationInProgress, 15000);
        this._check(await waitFor(() => this._border(w1)), 'border returns when the overview closes',
            this._diag(w1));

        w1.minimize();
        this._check(await waitFor(() => !this._border(w1)), 'border hides while the window is minimised');
        await this._settle();
        w1.unminimize();
        this._check(await waitFor(() => this._border(w1)), 'border returns when the window is restored',
            this._diag(w1));
        await this._settle();
        await this._focus(w1);

        // Shortcut unpins.
        await this._shortcut();
        await this._expect(w1, () => !w1.is_above(), 'Super+Ctrl+T unpins the window');
        this._check(await waitFor(() => !this._border(w1)), 'border goes when the window is unpinned');
        this._check(await waitFor(() => this._iconName() === 'pin-off'), 'icon returns to the outline pin',
            `${this._iconName()}`);

        // Top bar button.
        await this._click(this._button(), Clutter.BUTTON_PRIMARY);
        await this._expect(w1, () => w1.is_above(), 'clicking the top bar button pins the focused window');
        this._check(global.display.focus_window === w1, 'focus stays on the window after the click',
            `${global.display.focus_window?.get_title()}`);
        await this._click(this._button(), Clutter.BUTTON_PRIMARY);
        await this._expect(w1, () => !w1.is_above(), 'clicking the button again unpins it');

        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await this._expect(w1, () => w1.on_all_workspaces && !w1.is_above(),
            'middle-click puts the window on all workspaces without pinning it');
        this._check(await waitFor(() => this._iconName() === 'pin-off-everywhere'),
            'icon shows the all-workspaces dot', `${this._iconName()}`);
        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await this._expect(w1, () => !w1.on_all_workspaces, 'middle-click again takes it off all workspaces');
        await this._settle();

        // Show on All Workspaces option.
        settings.set_boolean('stick-pinned-windows', true);
        await this._shortcut();
        await this._expect(w1, () => w1.is_above() && w1.on_all_workspaces,
            'with the option on, pinning also puts the window on all workspaces');
        this._check(await waitFor(() => this._iconName() === 'pin-on-everywhere'),
            'icon shows the filled pin with the dot', `${this._iconName()}`);
        await this._shortcut();
        await this._expect(w1, () => !w1.is_above() && !w1.on_all_workspaces,
            'unpinning hands the window back to its own workspace');
        await this._settle();

        await this._shortcut();
        await waitFor(() => w1.is_above() && w1.on_all_workspaces);
        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await this._expect(w1, () => w1.is_above() && !w1.on_all_workspaces,
            'middle-click takes a pinned window off all workspaces while the option is on');
        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await waitFor(() => w1.on_all_workspaces);
        await this._shortcut();
        await this._expect(w1, () => !w1.is_above() && w1.on_all_workspaces,
            'after a manual toggle, unpinning leaves the window on all workspaces');
        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await waitFor(() => !w1.on_all_workspaces);
        await this._settle();

        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await waitFor(() => w1.on_all_workspaces);
        await this._shortcut();
        await waitFor(() => w1.is_above());
        await this._shortcut();
        await this._expect(w1, () => !w1.is_above() && w1.on_all_workspaces,
            'a window the user put on all workspaces stays there after pin and unpin');
        await this._click(this._button(), Clutter.BUTTON_MIDDLE);
        await waitFor(() => !w1.on_all_workspaces);
        await this._settle();

        // Button placement and visibility.
        settings.set_string('panel-button-position', 'left');
        this._check(await waitFor(() => this._button()?.get_parent()?.get_parent() === Main.panel._leftBox),
            'position setting moves the button to the left section');
        settings.set_string('panel-button-position', 'center');
        this._check(await waitFor(() => this._button()?.get_parent()?.get_parent() === Main.panel._centerBox),
            'position setting moves the button to the centre section');
        settings.reset('panel-button-position');
        await waitFor(() => this._button()?.get_parent()?.get_parent() === Main.panel._rightBox);
        settings.set_boolean('show-panel-button', false);
        this._check(await waitFor(() => !this._button()), 'turning the button off removes it');
        settings.reset('show-panel-button');
        this._check(await waitFor(() => this._button()), 'turning it back on restores it');

        w1.minimize();
        w2.minimize();
        await waitFor(() => !global.display.focus_window);
        this._check(await waitFor(() => this._icon()?.opacity === 110), 'icon dims when no window is focused',
            `${this._icon()?.opacity} ${this._diag(w1)}`);
        await this._settle();
        w1.unminimize();
        w2.unminimize();
        await this._settle();
        await this._focus(w1);
        this._check(await waitFor(() => this._icon()?.opacity === 255),
            'icon brightens when a window is focused again', `${this._icon()?.opacity}`);

        // Leave a pinned, auto-stuck window for the disable step.
        await this._focus(w1);
        await this._shortcut();
        await this._expect(w1, () => w1.is_above() && w1.on_all_workspaces && this._border(w1),
            'window 1 left pinned and on all workspaces for the disable check');
        await this._screenshot('screenshot-pinned');
    }

    async _stepDisabled() {
        const ext = this._ext();
        this._check(ext?.state !== ACTIVE, 'extension is no longer ACTIVE in the shell', `state=${ext?.state}`);
        const w1 = this._window(WINDOW_1);
        if (!this._check(w1, 'window 1 still exists'))
            return;
        this._check(this._allBorders().length === 0, 'disable removes every border',
            `${this._allBorders().length} left`);
        this._check(!this._button(), 'disable removes the top bar button');
        this._check(w1.is_above(), 'disable leaves the window pinned (GNOME keeps the state)');
        this._check(!w1.on_all_workspaces, 'disable hands back the window it put on all workspaces');
        await this._focus(w1);
        await this._shortcut();
        await sleep(1000);
        this._check(w1.is_above(), 'the shortcut does nothing while the extension is off', this._diag(w1));
    }

    async _stepReenabled() {
        const ext = this._ext();
        this._check(ext?.state === ACTIVE, 'extension is ACTIVE again', `state=${ext?.state} error=${ext?.error}`);
        const w1 = this._window(WINDOW_1);
        const w2 = this._window(WINDOW_2);
        if (!this._check(w1 && w2, 'both windows still exist'))
            return;
        this._check(await waitFor(() => this._border(w1)), 'an already pinned window gets its border back');
        this._check(await waitFor(() => w1.on_all_workspaces),
            'the all-workspaces option applies again to the pinned window');
        this._check(this._button(), 'the top bar button is back');
        await this._focus(w1);
        this._check(await waitFor(() => this._iconName() === 'pin-on-everywhere'),
            'icon state is right after re-enabling', `${this._iconName()}`);
        await this._shortcut();
        await this._expect(w1, () => !w1.is_above() && !w1.on_all_workspaces && !this._border(w1),
            'the shortcut works again after re-enabling');
        this._settings().reset('stick-pinned-windows');

        // Right-click opens the preferences window.
        await this._click(this._button(), Clutter.BUTTON_SECONDARY);
        const prefsOpen = await waitFor(() => this._window(PREFS_TITLE), 30000);
        this._check(prefsOpen, 'right-click opens the preferences window');
        this._check(!w1.is_above(), 'right-click does not pin the window');
        if (prefsOpen) {
            await sleep(1500);
            await this._screenshot('screenshot-prefs');
            this._window(PREFS_TITLE).delete(global.get_current_time());
            this._check(await waitFor(() => !this._window(PREFS_TITLE), 10000), 'preferences window closes');
        }

        // Closing a pinned window cleans up without errors (checked in the log).
        await this._focus(w2);
        await this._shortcut();
        await this._expect(w2, () => w2.is_above() && this._border(w2), 'window 2 pinned before closing');
        w2.delete(global.get_current_time());
        this._check(await waitFor(() => !this._window(WINDOW_2), 10000), 'pinned window 2 closes');

        // Leave window 1 pinned so the shell shuts down with a border in place.
        await this._focus(w1);
        await this._shortcut();
        await this._expect(w1, () => w1.is_above() && this._border(w1),
            'window 1 left pinned for the shutdown check');

        // Focus stays on the pinned window throughout, so the icon has to be
        // right from the start instead of from the next focus change.
        await this._settle();
        Main.extensionManager.disableExtension(AOT_UUID);
        await waitFor(() => this._ext().state === INACTIVE);
        Main.extensionManager.enableExtension(AOT_UUID);
        await waitFor(() => this._ext().state === ACTIVE);
        this._check(global.display.focus_window === w1 && this._iconName() === 'pin-on' && this._icon().opacity === 255,
            'icon is right as soon as the extension is enabled',
            `${this._iconName()} ${this._icon()?.opacity} state=${this._ext().state} ${this._diag(w1)}`);
        this._check(await waitFor(() => this._border(w1)),
            'border is back as soon as the extension is enabled again', this._diag(w1));
    }

    async _stepCorners() {
        const settings = this._settings();
        settings.reset('match-window-corners');
        const names = ['square', 'round', 'uneven', 'seethrough', 'huge'];
        const mapped = await waitFor(() => names.every(name => this._window(`AOT Corner ${name}`)), 20000);
        if (!this._check(mapped, 'the windows with known corners are mapped'))
            return;
        const [square, round, uneven, seethrough, huge] = names.map(name => this._window(`AOT Corner ${name}`));
        await this._settle();

        for (const win of [square, round, uneven, seethrough, huge])
            win.make_above();
        await this._checkRadii(square, [0, 0, 0, 0], 'border matches a square window');
        await this._checkRadii(round, [13, 13, 13, 13], 'border matches a round window');
        await this._checkRadii(uneven, [21, 11, 6, 0], 'border matches uneven corners');
        await this._checkRadii(seethrough, [13, 13, 13, 13], 'border matches a see-through window');
        // The fixed radius is also what a border starts with, so wait for it to
        // be shown, which happens once the corners have been read.
        await waitFor(() => this._border(huge).visible);
        await this._checkRadii(huge, [16, 16, 16, 16], "border uses the fixed radius when corners can't be measured");

        const [early, drawn] = await this._openPinned();
        // Some versions give a window its size and its first drawing together, so
        // there it has already been drawn by now.
        this._record(true, 'a window is pinned as soon as it has a size', `drawn=${drawn}`);
        await waitFor(() => this._border(early));
        await this._checkRadii(early, [13, 13, 13, 13], 'border matches a window pinned as soon as it has a size');
        early.delete(global.get_current_time());

        // GNOME 49 took the flags argument away along with get_maximized().
        const flags = round.get_maximized ? [Meta.MaximizeFlags.BOTH] : [];
        round.maximize(...flags);
        await this._checkRadii(round, [0, 0, 0, 0], 'border turns square when the window is maximized');
        await this._settle();
        round.unmaximize(...flags);
        await this._checkRadii(round, [13, 13, 13, 13], 'border is round again when it is restored');
        await this._settle();

        round.minimize();
        await waitFor(() => !this._border(round));
        await this._settle();
        round.unminimize();
        await waitFor(() => this._border(round)?.visible);
        await this._checkRadii(round, [13, 13, 13, 13], 'border still matches after the window was minimized');
        await this._settle();

        settings.set_double('border-thickness', 10);
        const frame = round.get_frame_rect();
        round.move_resize_frame(true, frame.x, frame.y, frame.width + 40, frame.height + 40);
        await waitFor(() => round.get_frame_rect().width === frame.width + 40);
        // Long enough for the new size to have been measured.
        await sleep(500);
        await this._checkRadii(round, [22, 22, 22, 22], "a thick border doesn't change the measured corners");
        settings.reset('border-thickness');

        settings.set_boolean('match-window-corners', false);
        await this._checkRadii(round, [16, 16, 16, 16], 'turning matching off uses the fixed radius');
        settings.reset('match-window-corners');
        await this._checkRadii(round, [13, 13, 13, 13], 'turning it back on matches again');

        round.unmake_above();
        this._delayNextMeasurement(1000);
        round.make_above();
        const hidden = !this._border(round).visible;
        settings.set_boolean('match-window-corners', false);
        this._check(hidden && await waitFor(() => this._border(round).visible, 500),
            'turning matching off while the corners are being read shows the border', `hidden=${hidden}`);
        await sleep(1500);
        await this._checkRadii(round, [16, 16, 16, 16], 'corners read after matching was turned off are ignored');
        settings.reset('match-window-corners');
        await this._checkRadii(round, [13, 13, 13, 13], 'matching works again after that');

        round.unmake_above();
        const read = Shell.Screenshot.composite_to_stream;
        Shell.Screenshot.composite_to_stream = () => Promise.reject(new Error('made to fail by the test rig'));
        round.make_above();
        this._check(await waitFor(() => this._border(round).visible),
            'border still appears when reading the corners fails');
        await this._checkRadii(round, [16, 16, 16, 16], 'a failed read uses the fixed radius');
        Shell.Screenshot.composite_to_stream = read;

        // Stand-ins for apps that draw in several layers, which GTK can't do here.
        const frameRect = round.get_frame_rect();
        const bufferRect = round.get_buffer_rect();
        for (const [name, method, rect] of [
            ['a window larger than its main layer', 'get_frame_rect', frameRect],
            ['a window with a single pixel in its main layer', 'get_buffer_rect', bufferRect],
        ]) {
            round.unmake_above();
            rect.width *= method === 'get_frame_rect' ? 2 : 1000;
            round[method] = () => rect;
            round.make_above();
            this._check(await waitFor(() => this._border(round).visible), `${name} still gets a border`);
            await this._checkRadii(round, [16, 16, 16, 16], `${name} uses the fixed radius`);
            delete round[method];
        }

        // The first measurement finds round corners but ends last.
        round.unmake_above();
        this._delayNextMeasurement(2000);
        round.make_above();
        round.maximize(...flags);
        await waitFor(() => this._border(round).visible);
        await sleep(2500);
        await this._checkRadii(round, [0, 0, 0, 0], "a late measurement doesn't replace a newer one");
        round.unmaximize(...flags);
        await this._checkRadii(round, [13, 13, 13, 13], 'border is round again after that');
        await this._settle();

        const w1 = this._window(WINDOW_1);
        const pinned = [square, round, uneven, seethrough, huge, w1];
        this._check(await waitFor(() => pinned.every(win => this._border(win)?.visible)),
            'border is visible after measuring', pinned.map(win => this._border(win)?.visible).join());
        await this._screenshot('screenshot-corners');

        // Nothing waits after make_above() here, so each border goes while its
        // corners are still being read. The log check finds any error. The
        // extension is called directly because GNOME disables it a moment later.
        for (const win of [square, round, uneven]) {
            win.unmake_above();
            win.make_above();
        }
        square.unmake_above();
        uneven.delete(global.get_current_time());
        const {stateObj} = this._ext();
        stateObj.disable();
        const removed = this._allBorders().length === 0;
        await sleep(500);
        stateObj.enable();
        const closed = await waitFor(() => !this._window('AOT Corner uneven'));
        this._check(removed && closed && !this._border(square) && this._border(round),
            'unpinning, closing and disabling right after pinning is safe', `removed=${removed} closed=${closed}`);

        for (const win of [square, round, seethrough, huge])
            win.delete(global.get_current_time());
        await waitFor(() => !names.some(name => this._window(`AOT Corner ${name}`)));
        this._check(await waitFor(() => w1.is_above() && this._border(w1)?.visible),
            'window 1 left pinned with a matched border for the shutdown check', this._diag(w1));
    }
}
