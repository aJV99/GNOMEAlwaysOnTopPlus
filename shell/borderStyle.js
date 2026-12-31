// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import Gio from 'gi://Gio';
import St from 'gi://St';

import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
const ACCENT_COLOR_KEY = 'accent-color';

// GNOME 47+ accent colors, from libadwaita's src/stylesheet/_colors_public.scss.
const GNOME_ACCENT_COLORS = {
    blue:   '#3584e4',
    teal:   '#2190a4',
    green:  '#3a944a',
    yellow: '#c88800',
    orange: '#ed5b00',
    red:    '#e62d42',
    pink:   '#d56199',
    purple: '#9141ac',
    slate:  '#6f8396',
};

const DEFAULT_COLOR_HEX = '#bd93f9';
const HEX_COLOR_RE = /^#([0-9a-f]{6})$/i;

function parseHexColor(hex) {
    const match = HEX_COLOR_RE.exec(hex) ?? HEX_COLOR_RE.exec(DEFAULT_COLOR_HEX);
    const v = match[1];
    return {
        r: parseInt(v.substring(0, 2), 16),
        g: parseInt(v.substring(2, 4), 16),
        b: parseInt(v.substring(4, 6), 16),
    };
}

export class BorderStyle extends EventEmitter {
    constructor(settings) {
        super();

        const emitChanged = () => this.emit('changed');

        this._settings = settings;
        this._settings.connectObject(
            'changed::border-thickness', emitChanged,
            'changed::border-opacity', emitChanged,
            'changed::match-window-corners', emitChanged,
            'changed::corner-radius', emitChanged,
            'changed::use-accent-color', emitChanged,
            'changed::border-color', emitChanged,
            this
        );

        const ifaceSchema = Gio.SettingsSchemaSource.get_default()
            .lookup(INTERFACE_SCHEMA, true);
        this._ifaceSettings = ifaceSchema.has_key(ACCENT_COLOR_KEY)
            ? new Gio.Settings({settings_schema: ifaceSchema})
            : null;
        this._ifaceSettings?.connectObject(`changed::${ACCENT_COLOR_KEY}`, emitChanged, this);

        this._themeContext = St.ThemeContext.get_for_stage(global.stage);
        this._themeContext.connectObject('notify::scale-factor', emitChanged, this);
    }

    destroy() {
        this._settings.disconnectObject(this);
        this._settings = null;

        this._ifaceSettings?.disconnectObject(this);
        this._ifaceSettings = null;

        this._themeContext.disconnectObject(this);
        this._themeContext = null;
    }

    // St draws whole pixels only, so a thickness saved as 3.5 counts as 4.
    get thickness() {
        return Math.round(this._settings.get_double('border-thickness'));
    }

    // How many screen pixels St draws for one CSS pixel.
    get scaleFactor() {
        return this._themeContext.scale_factor;
    }

    get matchesWindow() {
        return this._settings.get_boolean('match-window-corners');
    }

    // radii are the window's own corners in screen pixels, or null to use the
    // fixed radius.
    cssFor(radii) {
        const {r, g, b} = parseHexColor(this._resolveColorHex());
        const color = `rgba(${r}, ${g}, ${b}, ${this._settings.get_double('border-opacity')})`;
        // St measures a radius to the border's outer edge, so the thickness is
        // added to make the inner edge fit the window.
        const radius = radii
            ? radii.map(corner => `${corner > 0 ? corner / this.scaleFactor + this.thickness : 0}px`).join(' ')
            : `${this._settings.get_double('corner-radius')}px`;
        return `border: ${this.thickness}px solid ${color};border-radius: ${radius};`;
    }

    _resolveColorHex() {
        if (this._ifaceSettings && this._settings.get_boolean('use-accent-color')) {
            const name = this._ifaceSettings.get_string(ACCENT_COLOR_KEY);
            const hex = GNOME_ACCENT_COLORS[name];
            if (hex)
                return hex;
        }
        return this._settings.get_string('border-color');
    }
}
