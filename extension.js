// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {PanelButton} from './shell/panelButton.js';
import {WindowTracker} from './shell/windowTracker.js';

const TOGGLE_KEYBINDING = 'toggle-always-on-top';

export default class AlwaysOnTopIndicatorExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._windowTracker = new WindowTracker(this._settings);
        this._panelButton = new PanelButton(this, this._settings, this._windowTracker);

        Main.wm.addKeybinding(
            TOGGLE_KEYBINDING,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL,
            () => this._windowTracker.focusedWindow?.togglePinned()
        );
    }

    disable() {
        Main.wm.removeKeybinding(TOGGLE_KEYBINDING);

        this._panelButton.destroy();
        this._panelButton = null;

        this._windowTracker.destroy();
        this._windowTracker = null;

        this._settings = null;
    }
}
