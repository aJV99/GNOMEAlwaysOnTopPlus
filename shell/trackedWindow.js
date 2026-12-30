// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {WindowBorder} from './windowBorder.js';

export const STICK_KEY = 'stick-pinned-windows';

export class TrackedWindow {
    constructor(metaWindow, settings, borderStyle, onChanged) {
        this._metaWindow = metaWindow;
        this._settings = settings;
        this._borderStyle = borderStyle;
        this._border = null;
        // True only while this extension is what put the window on all workspaces.
        this._stuck = false;

        metaWindow.connectObject(
            'notify::above', () => {
                this.syncOnAllWorkspaces();
                this.syncBorder();
                onChanged();
            },
            'notify::minimized', () => this.syncBorder(),
            'workspace-changed', () => this.syncBorder(),
            'notify::on-all-workspaces', () => onChanged(),
            this
        );

        this.syncOnAllWorkspaces();
        this.syncBorder();
    }

    destroy() {
        this._metaWindow.disconnectObject(this);
        this._removeBorder();
    }

    // For disable(), when the window stays open and may need to go back to its
    // own workspace. A closed window only needs destroy().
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
        const activeWorkspace = global.workspace_manager.get_active_workspace();
        return this.pinned &&
            !this._metaWindow.minimized &&
            !Main.overview.visible &&
            this._metaWindow.located_on_workspace(activeWorkspace);
    }

    _ensureBorder() {
        if (this._border || !this._metaWindow.get_compositor_private())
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
