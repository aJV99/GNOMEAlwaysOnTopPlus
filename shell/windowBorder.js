// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import GLib from 'gi://GLib';
import St from 'gi://St';

import {measureCorners} from './windowCorners.js';

// Long enough for a resize to finish, so it is measured once.
const RESIZE_SETTLE_MS = 100;

export class WindowBorder {
    constructor(metaWindow, borderStyle, onDestroyed) {
        this._metaWindow = metaWindow;
        this._windowActor = metaWindow.get_compositor_private();
        this._borderStyle = borderStyle;
        this._radii = null;
        this._measuring = null;
        this._settleTimeoutId = 0;

        this._actor = new St.Bin({
            name: 'always-on-top-indicator-border',
            style: borderStyle.cssFor(null),
            // Shown once the corners are measured, so a wrong radius never flashes.
            visible: !borderStyle.matchesWindow,
        });
        this._windowActor.add_child(this._actor);
        this._applyGeometry();

        metaWindow.connectObject(
            'size-changed', () => {
                this._applyGeometry();
                if (borderStyle.matchesWindow)
                    this._matchCornersOnceSettled();
            },
            'position-changed', () => this._applyGeometry(),
            this
        );
        // A window can be pinned before it has drawn anything to measure.
        this._windowActor.connectObject('first-frame', () => {
            if (borderStyle.matchesWindow)
                this._matchCorners();
        }, this);
        borderStyle.connectObject('changed', () => this._onStyleChanged(), this);

        // Closing a window can destroy its actor, and the border with it, before
        // the window emits unmanaged. Nothing may touch the border after that.
        this._actor.connectObject('destroy', () => {
            this._disconnectSignals();
            onDestroyed();
        }, this);

        if (borderStyle.matchesWindow)
            this._matchCorners();
    }

    destroy() {
        this._disconnectSignals();
        this._actor.destroy();
    }

    _disconnectSignals() {
        this._stopMeasuring();
        this._metaWindow.disconnectObject(this);
        this._windowActor.disconnectObject(this);
        this._borderStyle.disconnectObject(this);
        this._actor.disconnectObject(this);
    }

    _onStyleChanged() {
        if (!this._borderStyle.matchesWindow) {
            this._stopMeasuring();
            this._radii = null;
            this._actor.show();
        } else if (!this._radii) {
            this._matchCorners();
        }
        this._actor.set_style(this._borderStyle.cssFor(this._radii));
        this._applyGeometry();
    }

    _matchCornersOnceSettled() {
        if (this._settleTimeoutId)
            GLib.source_remove(this._settleTimeoutId);
        this._settleTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RESIZE_SETTLE_MS, () => {
            this._settleTimeoutId = 0;
            this._matchCorners();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _matchCorners() {
        const measuring = measureCorners(this._metaWindow, this._borderStyle.scaleFactor);
        this._measuring = measuring;
        const radii = await measuring;
        // By now a newer measurement may have started, matching may have been
        // turned off, or the border may be gone.
        if (this._measuring !== measuring)
            return;

        this._radii = radii;
        this._actor.set_style(this._borderStyle.cssFor(radii));
        this._actor.show();
    }

    _stopMeasuring() {
        this._measuring = null;
        if (this._settleTimeoutId)
            GLib.source_remove(this._settleTimeoutId);
        this._settleTimeoutId = 0;
    }

    _applyGeometry() {
        const frame = this._metaWindow.get_frame_rect();
        // A window being unmapped can report an empty frame, and sizing the
        // border from it triggers Clutter allocation warnings.
        if (frame.width <= 0 || frame.height <= 0)
            return;

        // The window actor starts at the buffer rectangle, which includes any
        // client-side shadow, so the frame's position is relative to that.
        const buffer = this._metaWindow.get_buffer_rect();
        const width = this._borderStyle.thickness * this._borderStyle.scaleFactor;
        // A maximized window ends at the edges of the screen, where a border
        // around it can't be seen, so there it is drawn inside the window.
        const {fullscreen, maximized_horizontally, maximized_vertically} = this._metaWindow;
        const outsideX = maximized_horizontally && !fullscreen ? 0 : width;
        const outsideY = maximized_vertically && !fullscreen ? 0 : width;
        // GNOME may draw a window enlarged on a HiDPI screen, with the border in
        // it. Shrinking the border by as much keeps its size in screen pixels.
        const enlargement = this._windowActor.get_child_transform().get_x_scale();
        this._actor.set_scale(1 / enlargement, 1 / enlargement);
        this._actor.set_position(
            (frame.x - buffer.x - outsideX) / enlargement,
            (frame.y - buffer.y - outsideY) / enlargement
        );
        this._actor.set_size(frame.width + 2 * outsideX, frame.height + 2 * outsideY);
    }
}
