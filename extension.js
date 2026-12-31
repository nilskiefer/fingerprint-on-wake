// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {AuthPromptStatus} from 'resource:///org/gnome/shell/gdm/authPrompt.js';
import {getLoginManager} from 'resource:///org/gnome/shell/misc/loginManager.js';
import {TransientSignalHolder} from 'resource:///org/gnome/shell/misc/signalTracker.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export default class FingerprintOnWake extends Extension {
    enable() {
        const shield = Main.screenShield;
        if (!shield?._shortLightbox || !shield._longLightbox)
            return;

        this._signals = new TransientSignalHolder(this);
        const queue = () => this._queuePrompt(shield);
        shield.connectObject(
            'locked-changed', queue,
            'lock-screen-shown', queue,
            'wake-up-screen', queue,
            this._signals);

        // Manual and idle blanking can end without a wake-up-screen signal.
        for (const overlay of [shield._shortLightbox, shield._longLightbox])
            overlay.connectObject('notify::visible', queue, this._signals);
        queue();
    }

    _queuePrompt(shield) {
        if (this._pending || !shield.locked)
            return;

        this._pending = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._pending = 0;
            if (Main.sessionMode.currentMode === 'unlock-dialog' &&
                shield.locked && shield.lockScreenShown &&
                !shield._shortLightbox.visible && !shield._longLightbox.visible &&
                !getLoginManager().preparingForSleep &&
                !Main.timeLimitsManager.shouldLockSession)
                this._startBehindClock(shield._dialog);
            return GLib.SOURCE_REMOVE;
        });
    }

    _startBehindClock(dialog) {
        const box = dialog?._promptBox;
        if (!box || box.visible || !dialog._clock || dialog._activePage !== dialog._clock ||
            typeof dialog._ensureAuthPrompt !== 'function')
            return;

        if (dialog._authPrompt &&
            dialog._authPrompt.verificationStatus !== AuthPromptStatus.NOT_VERIFYING)
            return;

        dialog._ensureAuthPrompt();
        if (dialog._authPrompt && !this._guard)
            this._keepClockFocus(dialog, box, dialog._authPrompt);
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
        if (this._pending)
            GLib.Source.remove(this._pending);
        this._pending = 0;
    }
}
