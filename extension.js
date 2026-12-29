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

import {WindowTracker} from './shell/windowTracker.js';

const TOGGLE_KEYBINDING = 'toggle-always-on-top';
const PANEL_BUTTON_KEY = 'show-panel-button';
const PANEL_POSITION_KEY = 'panel-button-position';
const PANEL_INDEX_KEY = 'panel-button-index';

// Panel icon opacity while no pinnable window is focused.
const NO_WINDOW_ICON_OPACITY = 110;

export default class AlwaysOnTopIndicatorExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._windowTracker = new WindowTracker(this._settings);

        Main.wm.addKeybinding(
            TOGGLE_KEYBINDING,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => this._windowTracker.focusedWindow?.togglePinned()
        );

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
        this._windowChangedId = this._windowTracker.connect(
            'window-changed',
            () => this._updatePanelButton()
        );
        this._syncPanelButton();
    }

    disable() {
        Main.wm.removeKeybinding(TOGGLE_KEYBINDING);

        for (const id of this._panelButtonChangedIds ?? [])
            this._settings.disconnect(id);
        this._panelButtonChangedIds = null;
        this._settings = null;

        if (this._focusWindowId) {
            global.display.disconnect(this._focusWindowId);
            this._focusWindowId = null;
        }
        if (this._windowChangedId) {
            this._windowTracker.disconnect(this._windowChangedId);
            this._windowChangedId = null;
        }
        this._destroyPanelButton();

        this._windowTracker.destroy();
        this._windowTracker = null;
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
                this._windowTracker.focusedWindow?.toggleOnAllWorkspaces();
            else
                this._windowTracker.focusedWindow?.togglePinned();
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

        const focusedWindow = this._windowTracker.focusedWindow;
        const pinned = focusedWindow?.pinned ?? false;
        const everywhere = focusedWindow?.onAllWorkspaces ?? false;
        this._panelIcon.gicon = this._panelIcons[+pinned][+everywhere];
        this._panelIcon.opacity = focusedWindow ? 255 : NO_WINDOW_ICON_OPACITY;
    }
}
