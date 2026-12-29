// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import Meta from 'gi://Meta';

import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {BorderStyle} from './borderStyle.js';
import {TrackedWindow} from './trackedWindow.js';

const STICK_KEY = 'stick-pinned-windows';

const SUPPORTED_WINDOW_TYPES = new Set([
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
    Meta.WindowType.UTILITY,
]);

export class WindowTracker extends EventEmitter {
    constructor(settings) {
        super();

        this._settings = settings;
        this._borderStyle = new BorderStyle(settings);
        this._windows = new Map();

        settings.connectObject(`changed::${STICK_KEY}`, () => {
            for (const trackedWindow of this._windows.values())
                trackedWindow.syncOnAllWorkspaces();
        }, this);
        global.display.connectObject(
            'window-created', (_display, metaWindow) => this._trackWindow(metaWindow),
            this
        );
        global.workspace_manager.connectObject(
            'workspace-switched', () => this._syncBorders(),
            this
        );
        Main.overview.connectObject(
            'showing', () => this._syncBorders(),
            'hidden', () => this._syncBorders(),
            this
        );

        for (const actor of global.get_window_actors()) {
            const metaWindow = actor.meta_window;
            if (metaWindow)
                this._trackWindow(metaWindow);
        }
    }

    destroy() {
        this._settings.disconnectObject(this);
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);

        for (const [metaWindow, trackedWindow] of this._windows) {
            metaWindow.disconnectObject(this);
            trackedWindow.release();
        }
        this._windows.clear();

        this._borderStyle.destroy();
        this._borderStyle = null;
        this._settings = null;
    }

    get focusedWindow() {
        return this._windows.get(global.display.focus_window) ?? null;
    }

    _trackWindow(metaWindow) {
        if (!metaWindow || !SUPPORTED_WINDOW_TYPES.has(metaWindow.get_window_type()))
            return;
        if (this._windows.has(metaWindow))
            return;

        this._windows.set(metaWindow, new TrackedWindow(
            metaWindow,
            this._settings,
            this._borderStyle,
            () => this.emit('window-changed')
        ));
        metaWindow.connectObject('unmanaged', () => this._untrackWindow(metaWindow), this);
    }

    _untrackWindow(metaWindow) {
        metaWindow.disconnectObject(this);
        this._windows.get(metaWindow).destroy();
        this._windows.delete(metaWindow);
    }

    _syncBorders() {
        for (const trackedWindow of this._windows.values())
            trackedWindow.syncBorder();
    }
}
