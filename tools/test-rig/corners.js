// GTK 4 windows with known corners for the test rig to measure. The radii are
// set here because the default ones differ between GTK versions.
// Usage: gjs -m corners.js NAME...
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import System from 'system';

const CSS = `
    .square { border-radius: 0; }
    .round:not(.maximized), .early { border-radius: 12px; }
    .uneven { border-radius: 20px 10px 5px 0; }
    .seethrough { border-radius: 12px; background: rgba(20, 20, 20, 0.7); }
    .seethrough headerbar { background: none; }
    .huge { border-radius: 60px; }
`;

const app = new Gtk.Application({flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const provider = new Gtk.CssProvider();
    provider.load_from_data(CSS, -1);
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider,
        Gtk.STYLE_PROVIDER_PRIORITY_USER);

    for (const name of ARGV) {
        const win = new Gtk.ApplicationWindow({
            application: app,
            title: `AOT Corner ${name}`,
            default_width: 420,
            default_height: 300,
        });
        win.add_css_class(name);
        win.present();
    }
});
System.exit(app.run([System.programInvocationName]));
