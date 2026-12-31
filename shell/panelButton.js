import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

const SHOW_KEY = 'show-panel-button';
const POSITION_KEY = 'panel-button-position';
const INDEX_KEY = 'panel-button-index';

const NO_WINDOW_ICON_OPACITY = 110;

const ACTIVATE_KEYS = [Clutter.KEY_Return, Clutter.KEY_KP_Enter, Clutter.KEY_space];

export class PanelButton {
    constructor(extension, settings, windowTracker) {
        this._extension = extension;
        this._settings = settings;
        this._windowTracker = windowTracker;

        // The top bar only reads the position and order when a button is added.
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
        this._windowTracker = null;
        this._settings = null;
        this._extension = null;
    }

    _addButton() {
        if (!this._settings.get_boolean(SHOW_KEY))
            return;

        this._icon = new St.Icon({style_class: 'system-status-icon'});

        // true means no menu, because a click acts on the focused window directly.
        this._button = new PanelMenu.Button(0.5, this._extension.metadata.name, true);
        this._button.add_child(this._icon);
        this._button.connectObject(
            'button-press-event', (_actor, event) => this._onPressed(event.get_button()),
            'touch-event', (_actor, event) => this._onTouched(event),
            'key-press-event', (_actor, event) => this._onKeyPressed(event),
            // The top bar destroys its buttons itself when the shell shuts down,
            // and focus can still change after that.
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
        // The icon goes first, because destroying the button would destroy it too.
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

    _onTouched(event) {
        if (event.type() !== Clutter.EventType.TOUCH_BEGIN)
            return Clutter.EVENT_PROPAGATE;

        return this._onPressed(Clutter.BUTTON_PRIMARY);
    }

    _onKeyPressed(event) {
        if (!ACTIVATE_KEYS.includes(event.get_key_symbol()))
            return Clutter.EVENT_PROPAGATE;

        // Holding the key down would pin and unpin the window over and over.
        if (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED)
            return Clutter.EVENT_STOP;

        return this._onPressed(Clutter.BUTTON_PRIMARY);
    }

    _updateIcon() {
        const focusedWindow = this._windowTracker.focusedWindow;
        let name = focusedWindow?.pinned ? 'pin-on' : 'pin-off';
        if (focusedWindow?.onAllWorkspaces)
            name += '-everywhere';

        const file = this._extension.dir.resolve_relative_path(`icons/${name}-symbolic.svg`);
        this._icon.gicon = Gio.FileIcon.new(file);
        this._icon.opacity = focusedWindow ? 255 : NO_WINDOW_ICON_OPACITY;
    }
}
