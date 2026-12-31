// SPDX-License-Identifier: GPL-2.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AuthPrompt, AuthPromptStatus} from 'resource:///org/gnome/shell/gdm/authPrompt.js';
import {getLoginManager} from 'resource:///org/gnome/shell/misc/loginManager.js';
import {TransientSignalHolder} from 'resource:///org/gnome/shell/misc/signalTracker.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DISPLAY_CONFIG = 'org.gnome.Mutter.DisplayConfig';
const DISPLAY_ON = 0;

export default class FingerprintOnWake extends Extension {
    enable() {
        const shield = Main.screenShield;
        if (typeof shield?.connectObject !== 'function')
            return;

        this._signals = new TransientSignalHolder(this);
        const queue = () => this._queuePrompt(shield);
        shield.connectObject(
            'locked-changed', queue,
            'lock-screen-shown', queue,
            'wake-up-screen', queue,
            this._signals);

        const display = new Gio.DBusProxy({
            g_connection: Gio.DBus.session,
            g_name: DISPLAY_CONFIG,
            g_object_path: '/org/gnome/Mutter/DisplayConfig',
            g_interface_name: DISPLAY_CONFIG,
            g_flags: Gio.DBusProxyFlags.DO_NOT_AUTO_START,
        });
        this._display = display;
        display.init_async(GLib.PRIORITY_DEFAULT, null).then(() => {
            if (this._display !== display)
                return;
            display.connectObject('g-properties-changed', (_proxy, changed) => {
                if (changed.lookup_value('PowerSaveMode', null))
                    queue();
            }, this._signals);
            queue();
        }).catch(error => console.warn('Fingerprint on Wake: display unavailable', error));
    }

    _queuePrompt(shield) {
        if (this._pending || !shield.locked)
            return;

        this._pending = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._pending = 0;
            if (Main.sessionMode.currentMode === 'unlock-dialog' &&
                shield.locked && shield.lockScreenShown &&
                this._display?.get_cached_property('PowerSaveMode')?.unpack() === DISPLAY_ON &&
                !getLoginManager().preparingForSleep &&
                Main.timeLimitsManager?.shouldLockSession === false)
                this._startBehindClock(shield);
            return GLib.SOURCE_REMOVE;
        });
    }

    _startBehindClock(shield) {
        // GNOME 51 has no public hook for starting verification behind the clock.
        const dialog = shield?._dialog;
        const box = dialog?._promptBox;
        if (!(dialog instanceof St.Widget) || !(box instanceof St.Widget) || box.visible ||
            typeof dialog._ensureAuthPrompt !== 'function' ||
            dialog._ensureAuthPrompt.length !== 0)
            return;

        const current = box.get_first_child();
        if (current && (!(current instanceof AuthPrompt) ||
            current.verificationStatus !== AuthPromptStatus.NOT_VERIFYING))
            return;

        try {
            dialog._ensureAuthPrompt();
            const prompt = box.get_first_child();
            if (prompt instanceof AuthPrompt && !box.visible && !this._guard)
                this._keepClockFocus(dialog, box, prompt);
        } catch (error) {
            const focus = global.stage.key_focus;
            if (!box.visible && focus && box.contains(focus))
                dialog.grab_key_focus();
            this.disable();
            console.warn('Fingerprint on Wake: incompatible unlock dialog', error);
        }
    }

    _keepClockFocus(dialog, box, prompt) {
        const guard = new TransientSignalHolder(this);
        this._guard = guard;
        const release = () => {
            guard.destroy();
            this._guard = null;
        };
        prompt.connectObject('destroy', release, guard);

        let target;
        const keepFocus = () => {
            const focus = global.stage.key_focus;
            if (!box.visible && focus && prompt.contains(focus)) {
                target = focus;
                dialog.grab_key_focus();
            }
        };
        global.stage.connectObject('notify::key-focus', keepFocus, guard);
        box.connectObject('notify::visible', () => {
            if (!box.visible)
                return;
            release();
            if (global.stage.key_focus === dialog && target && prompt.contains(target))
                target.grab_key_focus();
        }, guard);
        keepFocus();
    }

    disable() {
        // unlock-dialog mode lets verification start while the clock is visible.
        this._guard?.destroy();
        this._guard = null;
        this._signals?.destroy();
        this._signals = null;
        this._display = null;
        if (this._pending)
            GLib.Source.remove(this._pending);
        this._pending = 0;
    }
}
