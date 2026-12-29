// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {WindowBorder} from './windowBorder.js';

const STICK_KEY = 'stick-pinned-windows';

export class TrackedWindow {
    constructor(metaWindow, settings, borderStyle, onChanged) {
        this._metaWindow = metaWindow;
        this._settings = settings;
        this._borderStyle = borderStyle;
        this._border = null;
        // True only while this extension is what put the window on all workspaces.
        this._stuck = false;

        this._handlers = {
            above: metaWindow.connect('notify::above', () => {
                this.syncOnAllWorkspaces();
                this.syncBorder();
                onChanged();
            }),
            minimized: metaWindow.connect('notify::minimized', () => this.syncBorder()),
            workspace: metaWindow.connect('workspace-changed', () => this.syncBorder()),
            sticky: metaWindow.connect('notify::on-all-workspaces', () => onChanged()),
        };

        this.syncOnAllWorkspaces();
        this.syncBorder();
    }

    destroy() {
        for (const id of Object.values(this._handlers)) {
            try {
                this._metaWindow.disconnect(id);
            } catch (_e) {
                // window may already be destroyed
            }
        }

        this._removeBorder();
    }

    // Hands the window back when the extension is disabled.
    release() {
        this.destroy();
        if (this._stuck)
            this._metaWindow.unstick();
    }

    get pinned() {
        return this._metaWindow.is_above();
    }

    get onAllWorkspaces() {
        return this._metaWindow.on_all_workspaces;
    }

    togglePinned() {
        if (this.pinned)
            this._metaWindow.unmake_above();
        else
            this._metaWindow.make_above();
    }

    toggleOnAllWorkspaces() {
        // A manual toggle takes the window out of the automatic option's hands.
        this._stuck = false;
        if (this.onAllWorkspaces)
            this._metaWindow.unstick();
        else
            this._metaWindow.stick();
    }

    syncOnAllWorkspaces() {
        const want = this._settings.get_boolean(STICK_KEY) && this.pinned;
        if (want && !this.onAllWorkspaces) {
            this._metaWindow.stick();
            this._stuck = true;
        } else if (!want && this._stuck) {
            // Only undo our own stick; a window the user made sticky stays so.
            this._metaWindow.unstick();
            this._stuck = false;
        }
    }

    syncBorder() {
        if (this._shouldShowBorder())
            this._ensureBorder();
        else
            this._removeBorder();
    }

    _shouldShowBorder() {
        if (Main.overview.visible)
            return false;
        if (!this.pinned)
            return false;
        if (this._metaWindow.minimized)
            return false;

        const activeWs = global.workspace_manager.get_active_workspace();
        const winWs = this._metaWindow.get_workspace();
        if (winWs && winWs !== activeWs && !this.onAllWorkspaces)
            return false;

        return true;
    }

    _ensureBorder() {
        if (this._border)
            return;
        if (!this._metaWindow.get_compositor_private())
            return;

        this._border = new WindowBorder(this._metaWindow, this._borderStyle, () => {
            this._border = null;
        });
    }

    _removeBorder() {
        this._border?.destroy();
        this._border = null;
    }
}
