# Soundboard Mic (Valenced plugin)

A modified version of `mlemception.soundboardmic` (from https://67.mlem.my) packaged as your own Valenced plugin repo.

## What it does

- **Unlock soundboard permissions** (toggle): lets you press/play locked soundboard sounds by routing them through your mic, even without Nitro or server permission.
- **Play every sound through mic** (toggle): routes *every* soundboard sound through your mic audio (even sounds you could normally send).
- Plays the sound through the voice mic path using the bundled native Android component (`loader.jar` / `mlem.sbmic.Loader`).

## Settings

- **Play every sound through mic** — force all soundboard plays through mic.
- **Play through mic only** — long-press any soundboard sound and choose this row in the preview sheet to play it through your mic without sending it as a soundboard effect.
- **Unlock soundboard permissions** — make locked sounds clickable and play them through mic.

## Install

Add this repository index URL to Valenced:

```
https://maltsoup.github.io/valenced-soundboard-mic/index.json
```

Or sideload the ZIP directly:

```
https://maltsoup.github.io/valenced-soundboard-mic/pool/local.soundboard-mic@1.1.1.zip
```

1. Install/enable the plugin.
2. Join a voice channel and open the soundboard.

> Note: mic injection requires the native Android component included in this plugin. If it fails to load, the plugin falls back to normal behavior.

## Build / package

Install dependencies and build the plugin bundle first:

```sh
npm run build
```

To (re)package the zip and regenerate the index:

```sh
python3 scripts/package.py https://maltsoup.github.io/valenced-soundboard-mic
```

This creates `docs/pool/local.soundboard-mic@<version>.zip` and updates `docs/index.json`.

## Credits

- Original plugin: **mlemception / Soundboard Mic** (`mlemception.soundboardmic`) from https://67.mlem.my/index.json
- Modified for custom toggles/behavior.
