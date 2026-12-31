import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

// How much of each corner to look at, in CSS pixels.
const SAMPLE_SIZE = 32;

// How opaque a pixel must be, compared with the window just inside the corner,
// to count as window. The shadow behind a rounded corner is fainter than this.
const EDGE_OPACITY = 0.7;

// A rounded corner leaves a gap between its curve and the square around it.
// Whatever the radius, the gap is this share of a square with sides that long.
const GAP_SHARE = 1 - Math.PI / 4;

// Returns the radius of each corner, in CSS order, or null if one can't be
// measured. Apps draw their own corners and GNOME doesn't know the radius.
export async function measureCorners(metaWindow, scaleFactor) {
    // This is what the app itself drew, so the border and any animation GNOME
    // is running on the window aren't in it. There is none until it first draws.
    const texture = metaWindow.get_compositor_private().get_texture()?.get_texture()?.get_plane(0);
    if (!texture)
        return null;

    const corners = findCorners(metaWindow, texture, scaleFactor);
    if (!corners)
        return null;

    const {left, top, right, bottom, size, scale} = corners;
    const last = size - 1;
    try {
        const radii = await Promise.all([
            measureCorner(texture, left, top, size, last, last),
            measureCorner(texture, right, top, size, 0, last),
            measureCorner(texture, right, bottom, size, 0, 0),
            measureCorner(texture, left, bottom, size, last, 0),
        ]);
        return radii.includes(null) ? null : radii.map(radius => radius / scale);
    } catch (e) {
        // The border stays hidden until this returns, so a failed read has to
        // fall back to the fixed radius instead of leaving the window unmarked.
        console.warn(`Always On Top+: could not read a window's corners: ${e.message}`);
        return null;
    }
}

// Finds where the square at each corner of the window starts in its texture.
function findCorners(metaWindow, texture, scaleFactor) {
    const frame = metaWindow.get_frame_rect();
    // A window being unmapped can report an empty frame.
    if (frame.width === 0 || frame.height === 0)
        return null;

    // The texture covers the buffer rectangle, which includes the shadow, and
    // has more pixels than that on a scaled monitor.
    const buffer = metaWindow.get_buffer_rect();
    const scaleX = texture.get_width() / buffer.width;
    const scaleY = texture.get_height() / buffer.height;
    const sampleSize = Math.min(SAMPLE_SIZE * scaleFactor, frame.width / 2, frame.height / 2);
    const size = Math.floor(sampleSize * Math.min(scaleX, scaleY));
    const left = Math.round((frame.x - buffer.x) * scaleX);
    const top = Math.round((frame.y - buffer.y) * scaleY);
    const right = Math.round((frame.x - buffer.x + frame.width) * scaleX) - size;
    const bottom = Math.round((frame.y - buffer.y + frame.height) * scaleY) - size;

    // Apps that draw in several layers can have a frame larger than this one,
    // or only a single pixel here. A read outside the texture never finishes.
    if (size < 1 || left < 0 || top < 0 ||
        right + size > texture.get_width() || bottom + size > texture.get_height())
        return null;

    return {left, top, right, bottom, size, scale: scaleX};
}

// innerX and innerY are the pixel of the square nearest the window's middle.
async function measureCorner(texture, x, y, size, innerX, innerY) {
    const opacities = await readOpacities(texture, x, y, size);
    const windowOpacity = opacities[innerY * size + innerX];
    // Firefox, for one, draws its content in another layer and leaves this
    // one empty.
    if (windowOpacity === 0)
        return null;

    const gapPixels = opacities.filter(opacity => opacity < windowOpacity * EDGE_OPACITY).length;
    const radius = radiusFromGap(gapPixels);
    if (radius > size)
        return null;
    // A stray pixel or two isn't a rounded corner.
    return radius < 1 ? 0 : radius;
}

function radiusFromGap(gapPixels) {
    return Math.sqrt(gapPixels / GAP_SHARE);
}

// Returns the opacity of every pixel in a square of the texture, row by row.
async function readOpacities(texture, x, y, size) {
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
    const opacities = [];
    for (let row = 0; row < size; row++) {
        for (let column = 0; column < size; column++)
            opacities.push(pixels[row * rowstride + column * channels + 3]);
    }
    return opacities;
}
