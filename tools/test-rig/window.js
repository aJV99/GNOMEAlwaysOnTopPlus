// A plain GTK 4 window for the test rig to pin. Usage: gjs -m window.js TITLE
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import System from 'system';

const title = ARGV[0] ?? 'AOT Rig Window';
const app = new Gtk.Application({flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({
        application: app,
        title,
        default_width: 560,
        default_height: 360,
    });
    win.set_child(new Gtk.Label({label: title}));
    win.present();
});
System.exit(app.run([System.programInvocationName]));
