// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

const SAMPLE_SIZE = 32;

// How opaque a pixel must be, compared with the window just inside the corner,
// to count as window. The shadow behind a rounded corner is fainter than this.
const EDGE_OPACITY = 0.7;

// Returns the radius of each corner, in CSS order, or null if one can't be
// measured. Apps draw their own corners and GNOME doesn't know the radius.
export async function measureCorners(metaWindow) {
    // This is what the app itself drew, so the border and any animation GNOME
    // is running on the window aren't in it.
    const texture = metaWindow.get_compositor_private().get_texture()?.get_texture()?.get_plane(0);
    const frame = metaWindow.get_frame_rect();
    // There is no texture before the window first draws, and a window being
    // unmapped can report an empty frame.
    if (!texture || frame.width === 0 || frame.height === 0)
        return null;

    // The texture covers the buffer rectangle, which includes the shadow, and
    // has more pixels than that on a scaled monitor.
    const buffer = metaWindow.get_buffer_rect();
    const scaleX = texture.get_width() / buffer.width;
    const scaleY = texture.get_height() / buffer.height;
    const size = Math.floor(Math.min(SAMPLE_SIZE, frame.width / 2, frame.height / 2) * Math.min(scaleX, scaleY));
    const left = Math.round((frame.x - buffer.x) * scaleX);
    const top = Math.round((frame.y - buffer.y) * scaleY);
    const right = Math.round((frame.x - buffer.x + frame.width) * scaleX) - size;
    const bottom = Math.round((frame.y - buffer.y + frame.height) * scaleY) - size;
    // Apps that draw in several layers can have a frame larger than this one,
    // or only a single pixel here. A read outside the texture never finishes.
    if (size < 1 || left < 0 || top < 0 ||
        right + size > texture.get_width() || bottom + size > texture.get_height())
        return null;

    try {
        const radii = await Promise.all([
            measureCorner(texture, left, top, size, false, false),
            measureCorner(texture, right, top, size, true, false),
            measureCorner(texture, right, bottom, size, true, true),
            measureCorner(texture, left, bottom, size, false, true),
        ]);
        return radii.includes(null) ? null : radii.map(radius => radius / scaleX);
    } catch (e) {
        // The border stays hidden until this returns, so a failed read has to
        // fall back to the fixed radius instead of leaving the window unmarked.
        console.warn(`Always On Top+: could not read a window's corners: ${e.message}`);
        return null;
    }
}

async function measureCorner(texture, x, y, size, flipX, flipY) {
    // GNOME Shell makes this call return a promise in its ui/screenshot.js. It
    // always writes a PNG as well, which isn't needed here.
    const pixbuf = await Shell.Screenshot.composite_to_stream(
        texture, x, y, size, size, 1,
        null, 0, 0, 1,
        Gio.MemoryOutputStream.new_resizable()
    );

    const pixels = pixbuf.get_pixels();
    const rowstride = pixbuf.get_rowstride();
    const channels = pixbuf.get_n_channels();
    // Counts from the window's corner, whichever corner this is.
    const alphaAt = (column, row) => {
        const pixelX = flipX ? size - 1 - column : column;
        const pixelY = flipY ? size - 1 - row : row;
        return pixels[pixelY * rowstride + pixelX * channels + 3];
    };

    const inner = alphaAt(size - 1, size - 1);
    // Firefox, for one, draws its content in another layer and leaves this
    // one empty.
    if (inner === 0)
        return null;

    let missing = 0;
    for (let row = 0; row < size; row++) {
        for (let column = 0; column < size; column++) {
            if (alphaAt(column, row) < inner * EDGE_OPACITY)
                missing++;
        }
    }

    // A square of side r loses r * r * (1 - PI / 4) when its corner is rounded.
    const radius = Math.sqrt(missing / (1 - Math.PI / 4));
    if (radius > size)
        return null;
    return radius < 1 ? 0 : radius;
}
