// Fork of "Always On Top Indicator" by perosredo
// https://github.com/perosredo/gnome-always-on-top-indicator

import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import Adw from 'gi://Adw';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const DEFAULT_COLOR_HEX = '#bd93f9';
const TOGGLE_KEYBINDING = 'toggle-always-on-top';

function hexToRgba(hex) {
    const rgba = new Gdk.RGBA();
    if (!rgba.parse(hex))
        rgba.parse(DEFAULT_COLOR_HEX);
    return rgba;
}

function rgbaToHex(rgba) {
    const channel = v => Math.round(v * 255).toString(16).padStart(2, '0');
    return `#${channel(rgba.red)}${channel(rgba.green)}${channel(rgba.blue)}`;
}

// Escape and Delete also have a character code, but type nothing.
function isCharacter(keyval) {
    return Gdk.keyval_to_unicode(keyval) >= 0x20 && keyval !== Gdk.KEY_Delete;
}

function createSpinRow(settings, key, rowProps, adjustmentProps) {
    const row = new Adw.SpinRow({
        adjustment: new Gtk.Adjustment(adjustmentProps),
        ...rowProps,
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function onSettingChanged(window, settings, key, callback) {
    const id = settings.connect(`changed::${key}`, callback);
    window.connect('close-request', () => settings.disconnect(id));
}

export default class AlwaysOnTopIndicatorPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: _('General'),
            icon_name: 'dialog-information-symbolic',
        });
        window.add(page);

        page.add(this._createAppearanceGroup(window, settings));
        page.add(this._createPinningGroup(window, settings));
    }

    _createAppearanceGroup(window, settings) {
        const ifaceSchema = Gio.SettingsSchemaSource.get_default()
            .lookup('org.gnome.desktop.interface', true);
        const accentColorAvailable = ifaceSchema.has_key('accent-color');

        const group = new Adw.PreferencesGroup({
            title: _('Appearance'),
            description: _('Configure the appearance of the border'),
        });

        const accentRow = new Adw.SwitchRow({
            title: _('Use System Accent Color'),
            subtitle: accentColorAvailable
                ? _('Match the GNOME desktop accent color.')
                : _('Requires GNOME 47 or newer.'),
            sensitive: accentColorAvailable,
        });
        group.add(accentRow);
        if (accentColorAvailable) {
            settings.bind('use-accent-color', accentRow, 'active',
                Gio.SettingsBindFlags.DEFAULT);
        } else {
            // Key exists in our schema but cannot take effect on this GNOME
            // version; present it as off so the UI matches the color that
            // actually drives the border.
            accentRow.active = false;
        }

        const thicknessRow = createSpinRow(settings, 'border-thickness', {
            title: _('Border Thickness'),
            subtitle: _('Thickness of the border in pixels'),
            width_chars: 6,
        }, {
            lower: 1,
            upper: 10,
            step_increment: 1,
            page_increment: 1,
        });
        // Earlier versions could save a fraction, which is drawn rounded.
        thicknessRow.value = Math.round(thicknessRow.value);
        group.add(thicknessRow);

        const colorButton = new Gtk.ColorDialogButton({
            dialog: new Gtk.ColorDialog({with_alpha: false}),
            valign: Gtk.Align.CENTER,
            rgba: hexToRgba(settings.get_string('border-color')),
        });
        colorButton.connect('notify::rgba', () => {
            const hex = rgbaToHex(colorButton.rgba);
            if (hex !== settings.get_string('border-color'))
                settings.set_string('border-color', hex);
        });
        onSettingChanged(window, settings, 'border-color', () => {
            colorButton.rgba = hexToRgba(settings.get_string('border-color'));
        });

        const colorRow = new Adw.ActionRow({
            title: _('Border Color'),
            subtitle: _('Used when the system accent color is disabled.'),
            activatable_widget: colorButton,
        });
        colorRow.add_suffix(colorButton);
        group.add(colorRow);
        if (accentColorAvailable) {
            settings.bind('use-accent-color', colorRow, 'visible',
                Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN);
        }

        group.add(createSpinRow(settings, 'border-opacity', {
            title: _('Border Opacity'),
            subtitle: _('0 (transparent) to 1 (fully opaque)'),
            digits: 2,
            width_chars: 6,
        }, {
            lower: 0.0,
            upper: 1.0,
            step_increment: 0.05,
            page_increment: 0.1,
        }));

        const matchRow = new Adw.SwitchRow({
            title: _('Match Window Corners'),
            subtitle: _("Follow each window's own corner rounding"),
        });
        group.add(matchRow);
        settings.bind('match-window-corners', matchRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);

        const radiusRow = createSpinRow(settings, 'corner-radius', {
            title: _('Corner Radius'),
            subtitle: _('Corner rounding in pixels'),
            digits: 1,
            width_chars: 6,
        }, {
            lower: 0.0,
            upper: 20.0,
            step_increment: 0.5,
            page_increment: 2.0,
        });
        group.add(radiusRow);
        settings.bind('match-window-corners', radiusRow, 'visible',
            Gio.SettingsBindFlags.GET | Gio.SettingsBindFlags.INVERT_BOOLEAN);

        return group;
    }

    _createPinningGroup(window, settings) {
        const group = new Adw.PreferencesGroup({
            title: _('Pinning'),
            description: _('Pin or unpin the focused window'),
        });

        const shortcutLabel = new Gtk.ShortcutLabel({
            disabled_text: _('Disabled'),
            valign: Gtk.Align.CENTER,
        });
        const updateShortcutLabel = () => {
            shortcutLabel.accelerator = settings.get_strv(TOGGLE_KEYBINDING)[0] ?? '';
        };
        updateShortcutLabel();
        onSettingChanged(window, settings, TOGGLE_KEYBINDING, updateShortcutLabel);

        const resetButton = new Gtk.Button({
            icon_name: 'edit-undo-symbolic',
            tooltip_text: _('Reset to default'),
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        resetButton.connect('clicked', () => settings.reset(TOGGLE_KEYBINDING));

        const shortcutRow = new Adw.ActionRow({
            title: _('Toggle Always on Top'),
            subtitle: _('Click to set a new shortcut'),
            activatable: true,
        });
        shortcutRow.add_suffix(shortcutLabel);
        shortcutRow.add_suffix(resetButton);
        shortcutRow.connect('activated', () => this._captureShortcut(window, settings));
        group.add(shortcutRow);

        const panelButtonRow = new Adw.ExpanderRow({
            title: _('Top Bar Button'),
            subtitle: _('Click pins or unpins, middle-click toggles all workspaces, right-click opens these settings'),
            show_enable_switch: true,
        });
        group.add(panelButtonRow);
        settings.bind('show-panel-button', panelButtonRow, 'enable-expansion',
            Gio.SettingsBindFlags.DEFAULT);

        const positions = ['left', 'center', 'right'];
        const positionRow = new Adw.ComboRow({
            title: _('Position'),
            model: Gtk.StringList.new([_('Left'), _('Center'), _('Right')]),
            selected: positions.indexOf(settings.get_string('panel-button-position')),
        });
        positionRow.connect('notify::selected', () => {
            settings.set_string('panel-button-position', positions[positionRow.selected]);
        });
        panelButtonRow.add_row(positionRow);

        panelButtonRow.add_row(createSpinRow(settings, 'panel-button-index', {
            title: _('Order'),
            subtitle: _('Place among the other items there; 0 is first'),
        }, {
            lower: 0,
            upper: 20,
            step_increment: 1,
        }));

        const stickRow = new Adw.SwitchRow({
            title: _('Show on All Workspaces'),
            subtitle: _('Pinned windows follow you across workspaces'),
        });
        group.add(stickRow);
        settings.bind('stick-pinned-windows', stickRow, 'active',
            Gio.SettingsBindFlags.DEFAULT);

        return group;
    }

    _captureShortcut(parent, settings) {
        const view = new Adw.ToolbarView({
            content: new Adw.StatusPage({
                icon_name: 'preferences-desktop-keyboard-shortcuts-symbolic',
                title: _('Press a Shortcut'),
                description: _('Esc to cancel, Backspace to disable'),
            }),
        });
        view.add_top_bar(new Adw.HeaderBar());

        const dialog = new Adw.Window({
            title: _('Set Shortcut'),
            modal: true,
            transient_for: parent,
            default_width: 400,
            default_height: 300,
            content: view,
        });

        const controller = new Gtk.EventControllerKey();
        controller.connect('key-pressed', (_controller, keyval, _keycode, state) => {
            const mask = state & Gtk.accelerator_get_default_mod_mask();
            const typesText = mask === Gdk.ModifierType.SHIFT_MASK && isCharacter(keyval);

            if (!mask && keyval === Gdk.KEY_Escape) {
                dialog.close();
            } else if (!mask && keyval === Gdk.KEY_BackSpace) {
                settings.set_strv(TOGGLE_KEYBINDING, []);
                dialog.close();
            } else if (mask && !typesText && Gtk.accelerator_valid(keyval, mask)) {
                // Lone modifiers, unmodified keys and Shift with a letter fall
                // through and keep the dialog waiting for a usable combination.
                const accelerator = Gtk.accelerator_name(Gdk.keyval_to_lower(keyval), mask);
                settings.set_strv(TOGGLE_KEYBINDING, [accelerator]);
                dialog.close();
            }
            return Gdk.EVENT_STOP;
        });
        dialog.add_controller(controller);
        dialog.present();
    }
}
