// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Meta from 'gi://Meta';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {BorderStyle} from './shell/borderStyle.js';
import {WindowBorder} from './shell/windowBorder.js';

const TOGGLE_KEYBINDING = 'toggle-always-on-top';
const PANEL_BUTTON_KEY = 'show-panel-button';
const PANEL_POSITION_KEY = 'panel-button-position';
const PANEL_INDEX_KEY = 'panel-button-index';
const STICK_KEY = 'stick-pinned-windows';

// Panel icon opacity while no pinnable window is focused.
const NO_WINDOW_ICON_OPACITY = 110;

const SUPPORTED_WINDOW_TYPES = new Set([
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
    Meta.WindowType.UTILITY,
]);

export default class AlwaysOnTopIndicatorExtension extends Extension {
    constructor(metadata) {
        super(metadata);
        this._windows = new Map();
    }

    enable() {
        this._settings = this.getSettings();
        this._overviewActive = Main.overview.visible;

        this._borderStyle = new BorderStyle(this._settings);

        Main.wm.addKeybinding(
            TOGGLE_KEYBINDING,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => this._toggleFocusedWindow()
        );

        this._stickPinned = this._settings.get_boolean(STICK_KEY);
        this._stickChangedId = this._settings.connect(`changed::${STICK_KEY}`, () => {
            this._stickPinned = this._settings.get_boolean(STICK_KEY);
            for (const metaWindow of this._windows.keys())
                this._syncSticky(metaWindow);
        });

        this._panelButtonChangedIds = [PANEL_BUTTON_KEY, PANEL_POSITION_KEY, PANEL_INDEX_KEY]
            .map(key => this._settings.connect(`changed::${key}`, () => {
                // Position and order only apply when the button is added, so rebuild it.
                this._destroyPanelButton();
                this._syncPanelButton();
            }));
        this._focusWindowId = global.display.connect(
            'notify::focus-window',
            () => this._updatePanelButton()
        );
        this._syncPanelButton();

        this._windowCreatedId = global.display.connect(
            'window-created',
            (_display, window) => this._setupWindow(window)
        );

        this._workspaceSwitchedId = global.workspace_manager.connect(
            'workspace-switched',
            () => this._refreshAll()
        );

        this._overviewShowingId = Main.overview.connect('showing', () => {
            this._overviewActive = true;
            this._refreshAll();
        });
        this._overviewHiddenId = Main.overview.connect('hidden', () => {
            this._overviewActive = false;
            this._refreshAll();
        });

        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            if (win)
                this._setupWindow(win);
        }
    }

    disable() {
        Main.wm.removeKeybinding(TOGGLE_KEYBINDING);

        if (this._stickChangedId) {
            this._settings.disconnect(this._stickChangedId);
            this._stickChangedId = null;
        }
        for (const id of this._panelButtonChangedIds ?? [])
            this._settings.disconnect(id);
        this._panelButtonChangedIds = null;
        this._settings = null;

        if (this._focusWindowId) {
            global.display.disconnect(this._focusWindowId);
            this._focusWindowId = null;
        }
        this._destroyPanelButton();

        if (this._windowCreatedId) {
            global.display.disconnect(this._windowCreatedId);
            this._windowCreatedId = null;
        }

        if (this._workspaceSwitchedId) {
            global.workspace_manager.disconnect(this._workspaceSwitchedId);
            this._workspaceSwitchedId = null;
        }

        if (this._overviewShowingId) {
            Main.overview.disconnect(this._overviewShowingId);
            this._overviewShowingId = null;
        }

        if (this._overviewHiddenId) {
            Main.overview.disconnect(this._overviewHiddenId);
            this._overviewHiddenId = null;
        }

        for (const [metaWindow, {stuck}] of [...this._windows]) {
            this._cleanupWindow(metaWindow);
            // Hand back windows this extension put on all workspaces.
            if (stuck)
                metaWindow.unstick();
        }
        this._windows.clear();

        this._borderStyle.destroy();
        this._borderStyle = null;
    }

    _focusedWindow() {
        const metaWindow = global.display.focus_window;
        return metaWindow && this._windows.has(metaWindow) ? metaWindow : null;
    }

    _toggleFocusedWindow() {
        const metaWindow = this._focusedWindow();
        if (!metaWindow)
            return;

        if (metaWindow.is_above())
            metaWindow.unmake_above();
        else
            metaWindow.make_above();
    }

    _toggleFocusedSticky() {
        const metaWindow = this._focusedWindow();
        if (!metaWindow)
            return;

        // A manual toggle takes the window out of the automatic option's hands.
        this._windows.get(metaWindow).stuck = false;
        if (metaWindow.on_all_workspaces)
            metaWindow.unstick();
        else
            metaWindow.stick();
    }

    _syncSticky(metaWindow) {
        const state = this._windows.get(metaWindow);
        if (!state)
            return;

        const want = this._stickPinned && metaWindow.is_above();
        if (want && !metaWindow.on_all_workspaces) {
            metaWindow.stick();
            state.stuck = true;
        } else if (!want && state.stuck) {
            // Only undo our own stick; a window the user made sticky stays so.
            metaWindow.unstick();
            state.stuck = false;
        }
    }

    _syncPanelButton() {
        if (!this._settings.get_boolean(PANEL_BUTTON_KEY)) {
            this._destroyPanelButton();
            return;
        }
        if (this._panelButton)
            return;

        const iconDir = this.dir.get_child('icons');
        const loadIcon = name => Gio.FileIcon.new(iconDir.get_child(`${name}-symbolic.svg`));
        // Indexed by [pinned][on all workspaces].
        this._panelIcons = [
            [loadIcon('pin-off'), loadIcon('pin-off-everywhere')],
            [loadIcon('pin-on'), loadIcon('pin-on-everywhere')],
        ];
        this._panelIcon = new St.Icon({style_class: 'system-status-icon'});

        // No menu: a click acts on the focused window directly.
        this._panelButton = new PanelMenu.Button(0.5, this.metadata.name, true);
        this._panelButton.add_child(this._panelIcon);
        this._panelPressId = this._panelButton.connect('button-press-event', (_actor, event) => {
            const button = event.get_button();
            if (button === Clutter.BUTTON_SECONDARY)
                this.openPreferences();
            else if (button === Clutter.BUTTON_MIDDLE)
                this._toggleFocusedSticky();
            else
                this._toggleFocusedWindow();
            return Clutter.EVENT_STOP;
        });
        // The top bar destroys its buttons itself when the shell shuts down.
        // Forget them then, so focus changes during shutdown leave them alone.
        this._panelDestroyId = this._panelButton.connect('destroy', () => {
            this._panelPressId = null;
            this._panelDestroyId = null;
            this._panelIcon = null;
            this._panelButton = null;
            this._panelIcons = null;
        });
        Main.panel.addToStatusArea(
            this.uuid,
            this._panelButton,
            this._settings.get_int(PANEL_INDEX_KEY),
            this._settings.get_string(PANEL_POSITION_KEY)
        );
        this._updatePanelButton();
    }

    _destroyPanelButton() {
        if (this._panelPressId) {
            this._panelButton.disconnect(this._panelPressId);
            this._panelPressId = null;
        }
        if (this._panelDestroyId) {
            this._panelButton.disconnect(this._panelDestroyId);
            this._panelDestroyId = null;
        }
        // Icon first: destroying the button would dispose it as a child.
        this._panelIcon?.destroy();
        this._panelIcon = null;
        this._panelButton?.destroy();
        this._panelButton = null;
        this._panelIcons = null;
    }

    _updatePanelButton() {
        if (!this._panelIcon)
            return;

        const metaWindow = this._focusedWindow();
        const pinned = metaWindow?.is_above() ?? false;
        const everywhere = metaWindow?.on_all_workspaces ?? false;
        this._panelIcon.gicon = this._panelIcons[+pinned][+everywhere];
        this._panelIcon.opacity = metaWindow ? 255 : NO_WINDOW_ICON_OPACITY;
    }

    _onAboveChanged(metaWindow) {
        this._syncSticky(metaWindow);
        this._updateWindowBorder(metaWindow);
        this._updatePanelButton();
    }

    _refreshAll() {
        for (const metaWindow of this._windows.keys())
            this._updateWindowBorder(metaWindow);
    }

    _setupWindow(metaWindow) {
        if (!metaWindow || !SUPPORTED_WINDOW_TYPES.has(metaWindow.get_window_type()))
            return;
        if (this._windows.has(metaWindow))
            return;

        const handlers = {
            above: metaWindow.connect('notify::above', () => this._onAboveChanged(metaWindow)),
            minimized: metaWindow.connect('notify::minimized', () => this._updateWindowBorder(metaWindow)),
            workspace: metaWindow.connect('workspace-changed', () => this._updateWindowBorder(metaWindow)),
            sticky: metaWindow.connect('notify::on-all-workspaces', () => this._updatePanelButton()),
            unmanaged: metaWindow.connect('unmanaged', () => this._cleanupWindow(metaWindow)),
        };

        this._windows.set(metaWindow, {handlers, border: null, stuck: false});
        this._syncSticky(metaWindow);
        this._updateWindowBorder(metaWindow);
    }

    _cleanupWindow(metaWindow) {
        const state = this._windows.get(metaWindow);
        if (!state)
            return;

        for (const id of Object.values(state.handlers)) {
            try {
                metaWindow.disconnect(id);
            } catch (_e) {
                // window may already be destroyed
            }
        }

        if (state.border)
            this._destroyBorder(metaWindow);

        this._windows.delete(metaWindow);
    }

    _shouldShowBorder(metaWindow) {
        if (this._overviewActive)
            return false;
        if (!metaWindow.is_above())
            return false;
        if (metaWindow.minimized)
            return false;

        const activeWs = global.workspace_manager.get_active_workspace();
        const winWs = metaWindow.get_workspace();
        if (winWs && winWs !== activeWs && !metaWindow.on_all_workspaces)
            return false;

        return true;
    }

    _updateWindowBorder(metaWindow) {
        if (this._shouldShowBorder(metaWindow))
            this._ensureBorder(metaWindow);
        else
            this._destroyBorder(metaWindow);
    }

    _ensureBorder(metaWindow) {
        const state = this._windows.get(metaWindow);
        if (!state || state.border)
            return;
        if (!metaWindow.get_compositor_private())
            return;

        state.border = new WindowBorder(metaWindow, this._borderStyle, () => {
            state.border = null;
        });
    }

    _destroyBorder(metaWindow) {
        const state = this._windows.get(metaWindow);
        if (!state || !state.border)
            return;

        state.border.destroy();
        state.border = null;
    }
}
