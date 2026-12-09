"""Shared geometry for the SL-P50P panels.

The panel generators draw from these numbers. build.py writes export() to build/geometry.json and
hands it to the page code. Nothing else restates them: not the build, not the UI.

Control-panel numbers marked "trace" are x positions in the 3020-wide trace the panel was drawn from; the panel
adds OX to them (an 18 px chassis border on each side). Everything export() returns is in final
panel coordinates."""
import math

PFX = 'slp-'                       # every id and class the player puts into a page starts with this


def pid(name):
    return PFX + name


# ---------------------------------------------------------------- top panel
TOP_W, TOP_H = 3056, 856
REF_W, REF_H = 1878, 534           # size of the reference image the top-panel fractions refer to
TOP_S = 3056 / 1829.4              # reference px -> panel px
TOP_OFFX, TOP_OFFY = 29.49 * TOP_S, 14.73 * TOP_S

_kr = round(26 * TOP_S)
MON_KNOB = {                        # monitor level knob
    'cx': round(1743.5 * TOP_S - TOP_OFFX), 'cy': round(466 * TOP_S - TOP_OFFY),
    'bezel_r': _kr, 'face_r': _kr - 4, 'pointer': _kr - 9,
}
BARS = 80                           # positions in each of the actual / track / start bar rows

# ---------------------------------------------------------------- control panel
CTL_W, CTL_H = 3056, 1198
OX = 18

_A, _B, _C = (132, 96), (104, 92), (229, 92)          # key top sizes: location/transport, digit, double-width
_c1, _c2, _c3 = 1353, 1477.5, 1602                    # digit-cluster columns (trace x)
_ry = [258, 369.5, 481, 592.5, 704]                   # digit-cluster rows
KEY_COLS, KEY_ROWS, KEY_B, KEY_C = (_c1, _c2, _c3), _ry, _B, _C

# (scan code the firmware expects, name, trace x, y, w, h), in drawing order
KEYPAD = [
    ('48', 'start', 1358, 85, *_A), ('44', 'actual', 1507, 85, *_A), ('42', 'track', 1655, 85, *_A), ('41', 'disc', 1804, 85, *_A),
    ('92', 'cursor left', _c1, _ry[0], *_B), ('91', 'cursor right', _c2, _ry[0], *_C),
    ('87', '7', _c1, _ry[1], *_B), ('88', '8', _c2, _ry[1], *_B), ('89', '9', _c3, _ry[1], *_B),
    ('84', '4', _c1, _ry[2], *_B), ('85', '5', _c2, _ry[2], *_B), ('86', '6', _c3, _ry[2], *_B),
    ('81', '1', _c1, _ry[3], *_B), ('82', '2', _c2, _ry[3], *_B), ('83', '3', _c3, _ry[3], *_B),
    ('80', '0', _c1, _ry[4], *_C), ('94', 'clear', _c3, _ry[4], *_B),
    ('28', 'search', 1808, 703, *_A),
    ('20', 'stop', 1354, 909, *_A), ('22', 'monitor play', 1582, 909, *_A), ('24', 'standby', 1808, 909, *_A),
]
ONLINE_KEYS = [('2A', 'on line stop', 2333, 904, *_A), ('26', 'on line play', 2565, 903, *_A)]
OPEN_KEY = ('2C', 'holder open', 98, 1074, 118, 56)   # metal pushbutton, read by the firmware like a key

JOG = {'cx': 2298, 'cy': 481, 'bezel_r': 228, 'disc_r': 221, 'finger_cx': 2308, 'finger_cy': 366, 'finger_r': 65, 'dot_r': 248}

# fader: printed scale (label, dB, y). The knob is drawn with its centre line on the 0 mark.
FADER_SCALE = [('+10', 10, 132), ('+5', 5, 202), ('0', 0, 270), ('5', -5, 341), ('10', -10, 411), ('15', -15, 481),
               ('20', -20, 551), ('25', -25, 620), ('30', -30, 691), ('40', -40, 775), ('50', -50, 802)]
FADER_INF_Y = 831                                     # the infinity mark: bottom of travel, silence
FADER_KNOB = {'x': 2792, 'y': 186, 'w': 110, 'h': 170, 'line_y': 270}
FADER_SLOT = {'x': 2838, 'y': 95, 'w': 18, 'h': 773}

# door window: a rectangle with a semicircular bite for the hub clamp (trace x)
_WX0, _WX1, _WY0, _WY1 = 109, 1179, 559, 776
_WA0, _WA1, _WR = 452.5, 835.5, 194


def _n(v):
    return str(int(v)) if float(v).is_integer() else str(v)


WINDOW_PATH = 'M %s %d L %s %d A %d %d 0 0 0 %s %d L %s %d L %s %d L %s %d Z' % (
    _n(_WX0 + OX), _WY0, _n(_WA0 + OX), _WY0, _WR, _WR, _n(_WA1 + OX), _WY0,
    _n(_WX1 + OX), _WY0, _n(_WX1 + OX), _WY1, _n(_WX0 + OX), _WY1)
HUB_X = (_WA0 + _WA1) / 2 + OX                                         # centre of the bite = the spindle
HUB_Y = _WY0 - math.sqrt(_WR ** 2 - ((_WA1 - _WA0) / 2) ** 2)
# The disc is a little narrower than the window (535 half-width): its top edge must stay below the top of the
# control panel, or it shows as a sliver at the seam with the display panel above. The hub is 527.9 down.
DISC_R = math.floor(HUB_Y) - 2

# ---------------------------------------------------------------- disc art
DISC_VIEW, DISC_ART_R = 1000, 490                                      # viewBox side and disc radius inside it


def export():
    """What the build and the page code need, in final panel coordinates."""
    return {
        'top': {'w': TOP_W, 'h': TOP_H},
        'ctl': {'w': CTL_W, 'h': CTL_H},
        'bars': BARS,
        'monKnob': {'cx': MON_KNOB['cx'], 'cy': MON_KNOB['cy'], 'pointer': MON_KNOB['pointer']},
        'jog': {'cx': JOG['cx'] + OX, 'cy': JOG['cy']},
        'fader': {'scale': [[db, y] for _, db, y in FADER_SCALE], 'infY': FADER_INF_Y, 'restY': FADER_KNOB['line_y']},
        'window': {'path': WINDOW_PATH, 'hubX': round(HUB_X, 3), 'hubY': round(HUB_Y, 3), 'discR': DISC_R},
        'disc': {'view': DISC_VIEW, 'r': DISC_ART_R},
        'keys': [{'code': k[0], 'name': k[1]} for k in KEYPAD + ONLINE_KEYS + [OPEN_KEY]],
    }
