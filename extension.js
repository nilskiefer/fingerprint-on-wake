// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AuthPromptStatus} from 'resource:///org/gnome/shell/gdm/authPrompt.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getLoginManager} from 'resource:///org/gnome/shell/misc/loginManager.js';

export default class FingerprintOnWake extends Extension {
    enable() {
        this._connections = [];
        this._pending = 0;
        const shield = Main.screenShield;
        if (!shield)
            return;

        const watch = (object, signal) => {
            const id = object.connect(signal, () => this._queuePrompt());
            this._connections.push([object, id]);
        };
        watch(shield, 'locked-changed');
        watch(shield, 'lock-screen-shown');
        watch(shield, 'wake-up-screen');

        watch(shield._shortLightbox, 'notify::visible');
        watch(shield._longLightbox, 'notify::visible');
        this._queuePrompt();
    }

    _queuePrompt() {
        if (this._pending || !Main.screenShield.locked)
            return;

        this._pending = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._pending = 0;
            const shield = Main.screenShield;
            if (Main.sessionMode.currentMode !== 'unlock-dialog' ||
                !shield.locked || !shield.lockScreenShown ||
                shield._shortLightbox.visible || shield._longLightbox.visible ||
                getLoginManager().preparingForSleep ||
                Main.timeLimitsManager.shouldLockSession)
                return GLib.SOURCE_REMOVE;

            this._startBehindClock(shield._dialog);
            return GLib.SOURCE_REMOVE;
        });
    }

    _startBehindClock(dialog) {
        if (!dialog || dialog._activePage !== dialog._clock ||
            dialog._promptBox.visible || typeof dialog._ensureAuthPrompt !== 'function')
            return;

        if (dialog._authPrompt &&
            dialog._authPrompt.verificationStatus !== AuthPromptStatus.NOT_VERIFYING)
            return;

        dialog._ensureAuthPrompt();
        const prompt = dialog._authPrompt;
        if (!prompt || this._guarded === prompt)
            return;

        this._releaseFocusGuard();
        this._guarded = prompt;
        const box = dialog._promptBox;
        const keepClockFocus = () => {
            const focus = global.stage.key_focus;
            if (!box.visible && focus && prompt.contains(focus))
                dialog.grab_key_focus();
        };
        const focusId = global.stage.connect('notify::key-focus', keepClockFocus);
        const visibleId = box.connect('notify::visible', () => {
            if (!box.visible)
                return;
            this._releaseFocusGuard();
            if (global.stage.key_focus === dialog)
                dialog._updateAuthBlocked();
        });
        const destroyId = prompt.connect('destroy', () => this._releaseFocusGuard());
        this._disconnectGuard = () => {
            global.stage.disconnect(focusId);
            box.disconnect(visibleId);
            prompt.disconnect(destroyId);
        };
        keepClockFocus();
    }

    _releaseFocusGuard() {
        this._disconnectGuard?.();
        this._disconnectGuard = null;
        this._guarded = null;
    }

    disable() {
        // Runs in unlock-dialog mode so the clock stays visible during verification.
        this._releaseFocusGuard();
        for (const [object, id] of this._connections)
            object.disconnect(id);
        this._connections = [];
        if (this._pending)
            GLib.Source.remove(this._pending);
        this._pending = 0;
    }
}
