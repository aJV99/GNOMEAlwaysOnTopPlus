// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import St from 'gi://St';

export class WindowBorder {
    constructor(metaWindow, borderStyle, onDestroyed) {
        this._metaWindow = metaWindow;
        this._borderStyle = borderStyle;

        this._actor = new St.Bin({
            // Named so it is identifiable in Clutter allocation warnings
            // (otherwise it logs as an anonymous "unnamed [StBin]").
            name: 'always-on-top-indicator-border',
            style_class: 'always-on-top-indicator-border',
            reactive: false,
            can_focus: false,
            track_hover: false,
            style: this._borderStyle.css,
        });
        // Parent the border onto the window's own actor so it moves, stacks,
        // and animates (workspace switches, minimize) together with the window
        // instead of chasing it from the chrome layer.
        metaWindow.get_compositor_private().add_child(this._actor);
        this._applyGeometry();

        this._sizeChangedId = metaWindow.connect('size-changed', () => this._applyGeometry());
        this._positionChangedId = metaWindow.connect('position-changed', () => this._applyGeometry());
        this._styleChangedId = borderStyle.connect('changed', () => {
            this._actor.set_style(this._borderStyle.css);
            this._applyGeometry();
        });

        // Closing a window can destroy its actor, and the border with it,
        // before the window reports itself unmanaged (it does with animations
        // off). Forget the border then, so nothing touches it afterwards.
        this._destroyId = this._actor.connect('destroy', () => {
            this._disconnectSignals();
            onDestroyed();
        });
    }

    destroy() {
        this._disconnectSignals();
        // destroy() also unparents the actor from the window actor.
        this._actor.destroy();
    }

    _disconnectSignals() {
        try {
            this._metaWindow.disconnect(this._sizeChangedId);
        } catch (_e) { /* gone */ }
        try {
            this._metaWindow.disconnect(this._positionChangedId);
        } catch (_e) { /* gone */ }
        this._borderStyle.disconnect(this._styleChangedId);
        this._actor.disconnect(this._destroyId);
    }

    _applyGeometry() {
        try {
            // The border is a child of the window actor, whose origin is the
            // buffer-rect origin (buffer includes any client-side-decoration
            // shadow margins). Translate the frame rect into that local space
            // so the border hugs the visible window, not the shadow.
            const frame = this._metaWindow.get_frame_rect();
            // A window that is unmapped or mid-teardown can report a degenerate
            // frame rect; pushing that into set_size triggers Clutter "tried to
            // allocate a size of -2147483648" warnings, so skip until the
            // geometry is real.
            if (!frame || frame.width <= 0 || frame.height <= 0)
                return;
            const buffer = this._metaWindow.get_buffer_rect();
            const width = this._borderStyle.width;
            this._actor.set_position(
                frame.x - buffer.x - width,
                frame.y - buffer.y - width
            );
            this._actor.set_size(frame.width + 2 * width, frame.height + 2 * width);
        } catch (_e) {
            // window may have been destroyed
        }
    }
}
