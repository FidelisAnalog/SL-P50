# SL-P50 virtual player

A web page that runs the control firmware of a prototype Technics SL-P50P professional CD player on emulated hardware, behind a drawing of the player's front panel. The keys, jog dial, fader and lamps on the page are wired to the firmware the way the player's were. It loads disc images and sound files and plays them through the browser, gated by the lines the firmware drives.

## Use it

Open `dist/standalone/SL-P50 Virtual Player.html` in a browser. It is one file with everything inside it: no server, no network requests. Click once inside the player to start sound.

Under the player is a bench: disc and door, pickup position, audio switching, fault injection, ROM sockets, and views of the firmware's state, memory, event log and display messages.

## Discs

"Choose files..." in the Disc and door card takes:

- a cue sheet together with the BIN or WAV files it names;
- a lone `.iso`, loaded as one data track;
- sound files (WAV, AIFF, FLAC, MP3, M4A, Ogg), which become a disc of one track each.

A disc made from sound files keeps each file's sample rate and bit depth; nothing is converted to CD format. Limits: 99 tracks, 74 minutes, each track at least 4 seconds, and a sample rate that 75 frames a second divides. If the files chosen run past 74 minutes, they are taken in order until one does not fit; that one and those after it are left off and named on the card. The order is by file name and can be changed on the card. Files are read in the browser and never leave the computer.

## Build

```
python3 build.py
```

Python 3, standard library only. It reads `src/`, `panels/`, `rom/`, `syms.json` and `ref/CDDAlogo.svg`, and writes:

| Output | What it is |
|---|---|
| `dist/standalone/SL-P50 Virtual Player.html` | The player as one file |
| `dist/embed/sl-p50p.js`, `sl-p50p.css` | The same player as two files, for a page on another site: add a `<div>`, load both, call `SLP50P.mount(div)` |
| `dist/embed/embed-test.html` | A host page with its own styles and clashing names, for checking the embed |
| `dist/embed/sl-p50p.md` | A page for a Jekyll "Just the Docs" site that mounts the player |
| `build/` | The generated panel drawings and geometry, to look at |

The same inputs always give the same bytes.

### How this repo publishes to myhi.fi

Nothing is copied by hand. Every push to `main` runs `.github/workflows/publish.yml`: the panel geometry check (`test/geometry-gate.py`), then the build, then a pull request in the site's repository (`FidelisAnalog/Documentation`) containing `sl-p50p.js` and `sl-p50p.css`, if they differ from what the site has. Merging that pull request puts the build live at `https://myhi.fi/tools/sl-p50p`.

The page that mounts the player belongs to the site's repository, not to this one.

## Layout

| Path | What it is |
|---|---|
| `panels/` | The front-panel drawings as Python that emits SVG, and the geometry they share |
| `src/engine/` | Z80 core, the machine (ports, timers, key matrix, LED chain, mechanism, subcode), disc images, sound-file headers, the worker |
| `src/ui/` | The page code: controls, display, sound output, disc intake, bench |
| `src/player.html`, `src/player.css` | The page fragment and its styles, all scoped to the mount |
| `rom/` | The two 8K firmware images |
| `syms.json` | Descriptive names for firmware routines, shown in the firmware views |
| `test/` | Checks, below |

## Tests

| Command | What it checks |
|---|---|
| `python3 test/geometry-gate.py` | The panel geometry against a recorded baseline |
| `node test/runtests.js` | 25 firmware scenarios driven through the key matrix |
| `node test/worker-audio.js` | The audio path: order, gains, VU meters, output selection |
| `node test/limits-check.js` | The firmware on discs of 99 tracks, 74 and 80 minutes |
| `node test/trap-check.js` | What the "no free software timer" stop records |
| `node test/mkimg.js`, `node test/mkaudio.js` | Make the test images and sound files (about 110 MB in `test/tmp`; FLAC, MP3 and M4A copies need ffmpeg) |
| `node test/image-check.js`, `audio-modes.js`, `soak.js` | Disc images, what the machine emits in each mode, a long random-activity run |
| `node test/discfiles-check.js` | Discs made from sound files: headers, layout, exact samples, refusals |
| `node test/lamps-check.js` | The firmware-driven panel lamps, in a browser (a few seconds) |
| `node test/browser-check.js` | The built player in Chrome with real mouse, keyboard and file input (about five minutes) |

The browser checks need `puppeteer-core` where Node can find it, or `PUPPETEER_DIR` set to a `node_modules` folder that has it, and Chrome.

## What is inferred or invented

No working player was available. What is here comes from the two ROM images, the service manual of the later production model, and photographs.

- **Routine names** in `syms.json` are descriptive labels made while reading the firmware, not Technics names.
- **Port FA bit 4 high = audio path open.** The schematic names the line MUTE M; the polarity is inferred from when the firmware raises it.
- **AUTO SE** is modelled as a short pulse when sound first appears with the path open. The real detector's level is not known; the threshold is adjustable.
- **Mechanism timing** (traverse speed, spin-up, settle) is invented and adjustable.
- **Switch inputs** for the limits, ready and disc detected are what the firmware reacts to; the hardware behind them is not confirmed.
- **The graphic display** is drawn from a reading of the messages the firmware sends, not from the display controller.
- **The cue lamp** is never lit: on the player it is wired to the remote socket, and nothing is connected to it here.
- **Three switch inputs** the firmware reads and two of its port outputs (FA bits 6 and 7) are shown but their purpose is not established.
- **Invented for the page:** the VU needles' flick at power-on, and the "2000s" and "Auto" settings of Meters. The meters are calibrated as the service manual sets them ("1980s"), which suits discs of the player's time; "2000s" makes them 9 dB less sensitive so discs mastered loud do not sit against the end stop. "Auto", the default, measures each track's average level when the disc goes in and uses the 2000s scale for tracks averaging above -16 dBFS.
- Not modelled: focus and tracking servos, the DAC and analogue filters, error concealment.

The "What is modelled" tab in the player says the same in more detail.

Seen in testing and not explained: on a disc close to 74 minutes, a short last track that starts in the final two minutes is not always reached when cued.

## Not checked

Only Chrome was used. Safari, Firefox and touch devices were not checked. Which sound formats and sample rates decode depends on the browser.

## Licences

- **This project:** Common Public Attribution License 1.0. Copyright (c) 2026 John P. Jones III. See [LICENSE](LICENSE).
- **Z80 core** (`src/engine/z80core.js`): Z80.js by Molly Howell, MIT licence, with three changes listed in [src/engine/Z80-LICENSE.md](src/engine/Z80-LICENSE.md).
- **Firmware** (`rom/`, and embedded in the built player): the control program of the prototype player, the work of its maker. It is included so the emulator has something to run and is not covered by this project's licence.
- **Compact Disc Digital Audio logo** (`ref/CDDAlogo.svg`, drawn on the panel): a trademark of its owner, shown as it appears on the player.
