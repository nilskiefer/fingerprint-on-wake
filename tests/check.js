// SPDX-License-Identifier: GPL-2.0-or-later

import GLib from 'gi://GLib';
import {AuthPrompt} from 'resource:///org/gnome/shell/gdm/authPrompt.js';
import {EventEmitter} from 'resource:///org/gnome/shell/misc/signals.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {UnlockDialog} from 'resource:///org/gnome/shell/ui/unlockDialog.js';
import FingerprintOnWake from './subject.js';

function check(condition, name) {
    if (!condition)
        throw new Error(name);
    console.log(`CHECK ${name}`);
}

class Verifier extends EventEmitter {
    starts = 0;
    async begin() { this.starts++; }
    reset() {}
    cancel() {}
    destroy() {}
}

export default class Test extends FingerprintOnWake {
    enable() {
        super.enable();
        Main.layoutManager.connectObject('startup-complete', () => {
            try {
                this.run();
                console.log('CHECK complete');
            } catch (error) {
                console.error(error);
            } finally {
                global.context.terminate();
            }
        }, this);
    }

    run() {
        const mode = this._display?.get_cached_property('PowerSaveMode');
        check(mode?.get_type_string() === 'i', 'Mutter reports display power state');
        const dialog = new UnlockDialog(Main.uiGroup);
        const shield = {_dialog: dialog};
        dialog.show();
        dialog.grab_key_focus();
        const verifier = new Verifier();
        this._startBehindClock({});
        check(!this._guard, 'missing Shell widgets leave the lock screen alone');
        const ensure = dialog._ensureAuthPrompt;
        let called = false;
        dialog._ensureAuthPrompt = function (newParameter) { called = true; };
        this._startBehindClock(shield);
        check(!called, 'changed prompt signature is skipped');
        dialog._ensureAuthPrompt = ensure;
        const create = AuthPrompt.prototype._createUserVerifier;
        try {
            AuthPrompt.prototype._createUserVerifier = () => verifier;
            this._startBehindClock(shield);
            check(this._guard && verifier.starts === 1, 'focus handlers attached');
            dialog._maybeDestroyAuthPrompt();
            check(!this._guard, 'destroying the hidden prompt releases focus handlers');
            this._startBehindClock(shield);
        } finally {
            AuthPrompt.prototype._createUserVerifier = create;
        }

        const prompt = dialog._authPrompt;
        check(verifier.starts === 2 && !dialog._promptBox.visible && dialog._clock.visible,
            'verification starts behind the clock');
        verifier.emit('ask-question', {
            serviceName: 'gdm-password', question: 'Password:', secret: true, answerHandler() {},
        });
        check(global.stage.key_focus === dialog, 'hidden input cannot take focus');
        this._startBehindClock(shield);
        check(verifier.starts === 2, 'repeated wake leaves active verification alone');
        dialog.cancel();
        this._startBehindClock(shield);
        check(verifier.starts === 3, 'wake after cancellation starts a new check');

        dialog._keyController = {get_key: () => [0, 97, 0, 'a']};
        dialog._onKeyPress();
        dialog._adjustment.remove_transition('value');
        dialog._adjustment.value = 1;
        check(dialog._promptBox.visible && !dialog._clock.visible,
            'typing opens the password field');
        check(prompt._entry.text === 'a' && prompt._entry.contains(global.stage.key_focus),
            'first character entered once and focus returned to the field');
        check(!this._guard, 'focus handlers released');
        this._startBehindClock(shield);
        check(!this._guard && verifier.starts === 3, 'visible prompt stays untouched');
        dialog.destroy();

        this._queuePrompt({locked: false});
        check(!this._pending, 'unlocked session ignores wake');
        this._queuePrompt({locked: true});
        const pending = this._pending;
        this._queuePrompt({locked: true});
        check(this._pending === pending, 'simultaneous wake signals share one callback');
        const changed = new UnlockDialog(Main.uiGroup);
        changed._ensureAuthPrompt = () => { throw new Error('test API change'); };
        this._startBehindClock({_dialog: changed});
        check(!this._signals && !this._guard && !this._display,
            'unexpected Shell error disconnects the extension');
        changed.destroy();
        check(pending && !GLib.MainContext.default().find_source_by_id(pending),
            'disable cancels pending wake');
    }

    disable() {
        Main.layoutManager.disconnectObject(this);
        super.disable();
    }
}
