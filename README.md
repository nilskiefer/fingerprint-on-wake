# Fingerprint on Wake

Unlock from the clock screen with your fingerprint, without pressing Space.
Click, swipe up or type to use your password.

Requires GNOME Shell 51 and working fingerprint unlock. Wake the display first.
This only works after you've signed in. It can't wake a sleeping computer.

## Install

1. Download the `.shell-extension.zip` from the
   [latest release](https://github.com/nilskiefer/fingerprint-on-wake/releases/latest).
2. From the download directory, run this without sudo.

   ```sh
   gnome-extensions install fingerprint-on-wake@nilskiefer.github.io.shell-extension.zip
   ```

3. Sign out and back in. Enable Fingerprint on Wake in Extensions or use this command.

   ```sh
   gnome-extensions enable fingerprint-on-wake@nilskiefer.github.io
   ```

To remove it, run `gnome-extensions uninstall fingerprint-on-wake@nilskiefer.github.io`.

## How it works

The extension checks Mutter's `PowerSaveMode` when the screen wakes.
In `unlock-dialog` mode it calls `_ensureAuthPrompt()` as GNOME would at
the start of a swipe. Focus stays on the clock until you open the
password prompt. Open it to see errors if the reader times out.

GNOME handles authentication, retries and password requirements. The extension
never reads keystrokes, passwords or fingerprints. If the display state is unknown
or the private prompt hook is missing, use the normal unlock prompt. [Report an issue](https://github.com/nilskiefer/fingerprint-on-wake/issues)
with your Shell version and how you locked the screen.

## Build and check

Run `./tests/run.sh` on GNOME Shell 51 with `dbus-run-session` installed.
It starts a temporary headless session and tests the real lock-screen widgets
with a simulated verifier. It doesn't use your fingerprint reader.

Run from the repository root with `gnome-extensions` and
[Shexli](https://pypi.org/project/shexli/) installed.

```sh
mkdir -p dist
gnome-extensions pack --force --extra-source=LICENSE --out-dir=dist .
shexli dist/fingerprint-on-wake@nilskiefer.github.io.shell-extension.zip
```

Tested on GNOME Shell 51.2. Shexli 0.2.1 reports `EGO-M-004` because its
version check stops at 50.

## License

[GNU General Public License, version 2 or later](LICENSE).
Codex generated the extension. The GNOME Extensions team hasn't reviewed it.
