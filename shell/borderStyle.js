// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.

// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import Gio from 'gi://Gio';

import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';

const INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
const ACCENT_COLOR_KEY = 'accent-color';
const BORDER_KEYS = [
    'border-thickness',
    'border-opacity',
    'corner-radius',
    'use-accent-color',
    'border-color',
];

// GNOME 47+ accent-color enum values, mapped to their libadwaita standalone
// hex values. Source: libadwaita src/stylesheet/_colors_public.scss.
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
    const match = HEX_COLOR_RE.exec(hex ?? '') ?? HEX_COLOR_RE.exec(DEFAULT_COLOR_HEX);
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

        this._settings = settings;
        this._settingsChangedIds = BORDER_KEYS.map(key =>
            this._settings.connect(`changed::${key}`, () => this.emit('changed')));

        const ifaceSchema = Gio.SettingsSchemaSource.get_default()
            .lookup(INTERFACE_SCHEMA, true);
        this._ifaceSettings = !!ifaceSchema && ifaceSchema.has_key(ACCENT_COLOR_KEY)
            ? new Gio.Settings({settings_schema: ifaceSchema})
            : null;
        if (this._ifaceSettings) {
            this._ifaceChangedId = this._ifaceSettings.connect(
                `changed::${ACCENT_COLOR_KEY}`,
                () => this.emit('changed')
            );
        }
    }

    destroy() {
        for (const id of this._settingsChangedIds)
            this._settings.disconnect(id);
        this._settingsChangedIds = [];
        this._settings = null;

        if (this._ifaceChangedId) {
            this._ifaceSettings.disconnect(this._ifaceChangedId);
            this._ifaceChangedId = null;
        }
        this._ifaceSettings = null;
    }

    get width() {
        return this._settings.get_double('border-thickness');
    }

    get css() {
        const {r, g, b} = parseHexColor(this._resolveColorHex());
        const color = `rgba(${r}, ${g}, ${b}, ${this._settings.get_double('border-opacity')})`;
        return `border: ${this.width}px solid ${color};` +
               `border-radius: ${this._settings.get_double('corner-radius')}px;`;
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
