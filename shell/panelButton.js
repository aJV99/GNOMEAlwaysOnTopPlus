// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const SHOW_KEY = 'show-panel-button';
const POSITION_KEY = 'panel-button-position';
const INDEX_KEY = 'panel-button-index';

// Panel icon opacity while no pinnable window is focused.
const NO_WINDOW_ICON_OPACITY = 110;

export class PanelButton {
    constructor(extension, settings, windowTracker) {
        this._extension = extension;
        this._settings = settings;
        this._windowTracker = windowTracker;

        const iconDir = extension.dir.get_child('icons');
        const loadIcon = name => Gio.FileIcon.new(iconDir.get_child(`${name}-symbolic.svg`));
        // Indexed by [pinned][on all workspaces].
        this._gicons = [
            [loadIcon('pin-off'), loadIcon('pin-off-everywhere')],
            [loadIcon('pin-on'), loadIcon('pin-on-everywhere')],
        ];

        // Position and order only apply when the button is added, so rebuild it.
        const rebuild = () => {
            this._removeButton();
            this._addButton();
        };
        settings.connectObject(
            `changed::${SHOW_KEY}`, rebuild,
            `changed::${POSITION_KEY}`, rebuild,
            `changed::${INDEX_KEY}`, rebuild,
            this
        );
        this._addButton();
    }

    destroy() {
        this._settings.disconnectObject(this);
        this._removeButton();
        this._gicons = null;
        this._windowTracker = null;
        this._settings = null;
        this._extension = null;
    }

    _addButton() {
        if (!this._settings.get_boolean(SHOW_KEY))
            return;

        this._icon = new St.Icon({style_class: 'system-status-icon'});

        // No menu: a click acts on the focused window directly.
        this._button = new PanelMenu.Button(0.5, this._extension.metadata.name, true);
        this._button.add_child(this._icon);
        this._button.connectObject(
            'button-press-event', (_actor, event) => this._onPressed(event.get_button()),
            // The top bar destroys its buttons itself when the shell shuts down.
            // Forget them then, so focus changes during shutdown leave them alone.
            'destroy', () => {
                this._disconnectSignals();
                this._icon = null;
                this._button = null;
            },
            this
        );
        global.display.connectObject('notify::focus-window', () => this._updateIcon(), this);
        this._windowTracker.connectObject('window-changed', () => this._updateIcon(), this);

        Main.panel.addToStatusArea(
            this._extension.uuid,
            this._button,
            this._settings.get_int(INDEX_KEY),
            this._settings.get_string(POSITION_KEY)
        );
        this._updateIcon();
    }

    _removeButton() {
        if (!this._button)
            return;

        this._disconnectSignals();
        // Icon first: destroying the button would dispose it as a child.
        this._icon.destroy();
        this._icon = null;
        this._button.destroy();
        this._button = null;
    }

    _disconnectSignals() {
        global.display.disconnectObject(this);
        this._windowTracker.disconnectObject(this);
        this._button.disconnectObject(this);
    }

    _onPressed(button) {
        if (button === Clutter.BUTTON_SECONDARY)
            this._extension.openPreferences();
        else if (button === Clutter.BUTTON_MIDDLE)
            this._windowTracker.focusedWindow?.toggleOnAllWorkspaces();
        else
            this._windowTracker.focusedWindow?.togglePinned();
        return Clutter.EVENT_STOP;
    }

    _updateIcon() {
        if (!this._icon)
            return;

        const focusedWindow = this._windowTracker.focusedWindow;
        const pinned = focusedWindow?.pinned ?? false;
        const everywhere = focusedWindow?.onAllWorkspaces ?? false;
        this._icon.gicon = this._gicons[+pinned][+everywhere];
        this._icon.opacity = focusedWindow ? 255 : NO_WINDOW_ICON_OPACITY;
    }
}
