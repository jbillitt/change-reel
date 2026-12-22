# The songbook: hooks and verses written by hand. No reel plays one unless it is asked for by name. About three reels in
# four get a new tune written from it instead (compose), so each is different and still moves like a composed one; the
# phrase generator writes the rest. A random tune can be correct and still be nobody's favourite, so the rhythm of the
# part a viewer hums, its shape and its chords each come from something a person wrote.
# A strain is (chords, four bars). Chords are "semitones above the key:quality". A bar is "degree:sixteenths ..." adding
# to 16, on the style's own scale: 0 is the key note, 7 its octave, r a rest. Hooks start away from the home chord so
# they arrive with a lift, and long notes sit on chord tones. Rests are where the narration goes.
import random

TUNES = {
    "pop": [
        ("Kettle On", ("5:maj 7:maj 9:min 0:maj", ["r:2 5:2 5:2 7:2 10:3 7:5", "r:2 6:2 6:2 8:2 11:3 8:5", "9:3 7:3 5:2 7:4 9:4", "9:2 8:2 7:8 r:4"]),
         ("0:maj 9:min 5:maj 7:maj", ["4:2 4:2 2:2 4:4 r:6", "5:2 5:2 2:2 5:4 r:6", "5:2 5:2 3:2 5:3 7:5 r:2", "6:4 4:4 r:8"])),
        ("Two Sugars", ("9:min 5:maj 0:maj 7:maj", ["9:2 9:2 7:2 5:6 r:4", "10:2 9:2 7:2 5:6 r:4", "9:2 9:2 7:2 4:3 7:5 r:2", "8:4 6:4 4:8"]),
         ("0:maj 5:maj 0:maj 7:maj", ["2:3 4:3 2:2 r:8", "3:3 5:3 3:2 r:8", "2:3 4:3 7:4 4:6", "6:4 4:4 1:8"])),
        ("Nine Thirty Bus", ("5:maj 0:maj 7:maj 9:min", ["5:3 7:3 10:2 7:4 r:4", "4:3 7:3 9:2 7:4 r:4", "6:3 8:3 11:2 8:4 r:4", "9:2 8:2 7:4 5:6 r:2"]),
         ("0:maj 7:maj 9:min 5:maj", ["4:2 r:2 4:2 2:4 r:6", "4:2 r:2 4:2 1:4 r:6", "2:2 r:2 5:2 7:4 r:6", "5:4 3:4 0:4 r:4"])),
    ],
    "funk": [
        ("Staff Kitchen", ("0:funkm9 0:funkm9 5:funk9 5:funk9", ["7:1 r:1 7:2 6:1 r:1 4:4 r:6", "r:4 2:1 3:1 4:2 6:2 4:2 r:4", "7:1 r:1 7:2 5:1 r:1 4:4 r:6", "r:4 9:2 7:2 5:2 4:2 2:4"]),
         ("0:funkm9 5:funk9 0:funkm9 5:funk9", ["0:2 r:1 0:1 2:2 r:10", "3:2 r:1 3:1 5:2 r:10", "0:2 r:1 0:1 2:2 4:2 r:8", "5:2 4:2 2:4 r:8"])),
        ("Photocopier", ("3:maj 5:funk9 0:funkm9 0:funkm9", ["6:3 4:3 6:2 9:4 r:4", "9:3 7:3 5:2 7:4 r:4", "7:2 r:1 7:1 6:2 4:4 r:6", "r:2 2:2 4:2 6:2 7:4 r:4"]),
         ("0:funkm9 0:funkm9 0:funkm9 5:funk9", ["0:1 r:1 0:1 r:1 2:2 r:2 0:2 r:6", "r:6 4:2 3:2 2:2 r:4", "0:1 r:1 0:1 r:1 2:2 r:2 4:2 r:6", "3:2 5:2 4:4 r:8"])),
    ],
    "arcade": [
        ("Extra Life", ("5:maj 7:maj 9:min 0:maj", ["7:2 7:1 7:1 10:4 7:4 5:4", "8:2 8:1 8:1 11:4 8:4 6:4", "9:2 9:1 9:1 12:4 9:4 7:4", "11:4 9:2 8:2 7:6 r:2"]),
         ("0:maj 4:min 5:maj 7:maj", ["0:2 2:2 4:4 2:4 r:4", "2:2 4:2 6:4 4:4 r:4", "3:2 5:2 7:4 5:4 r:4", "6:4 8:4 4:4 r:4"])),
        ("Boss Cleared", ("8:maj 10:maj 0:maj 0:maj", ["7:4 9:2 7:2 5:4 7:4", "8:4 10:2 8:2 6:4 8:4", "9:4 7:2 9:2 11:8", "9:2 7:2 4:4 7:8"]),
         ("0:maj 5:maj 7:maj 0:maj", ["4:3 4:3 2:2 4:4 r:4", "5:3 5:3 3:2 5:4 r:4", "6:3 6:3 4:2 6:4 r:4", "7:4 4:4 2:8"])),
        ("Bonus Round", ("5:maj 7:maj 4:min 9:min", ["5:2 7:2 10:4 7:2 5:2 r:4", "6:2 8:2 11:4 8:2 6:2 r:4", "9:3 8:3 6:2 4:4 6:4", "7:4 5:4 9:8"]),
         ("0:maj 7:maj 9:min 5:maj", ["7:2 4:2 2:2 4:2 7:4 r:4", "6:2 4:2 1:2 4:2 6:4 r:4", "5:2 2:2 0:2 2:2 5:4 r:4", "3:4 5:4 7:4 r:4"])),
    ],
    "rocksteady": [
        ("Sunday Shift", ("2:m7 7:7 0:maj 9:min", ["r:2 5:4 5:2 7:4 5:4", "r:2 4:4 4:2 6:4 8:4", "9:6 7:2 4:6 r:2", "5:6 4:2 2:6 r:2"]),
         ("0:maj 9:min 5:maj 7:7", ["4:6 2:2 4:6 r:2", "5:6 2:2 5:6 r:2", "5:4 3:4 0:6 r:2", "1:4 3:4 4:6 r:2"])),
        ("Low Tide Radio", ("5:maj 7:7 0:maj 9:min", ["r:2 7:3 7:3 5:6 r:2", "r:2 8:3 8:3 6:6 r:2", "r:2 9:3 7:3 4:6 r:2", "7:4 5:4 2:6 r:2"]),
         ("0:maj 5:maj 7:7 5:maj", ["0:4 2:4 4:6 r:2", "5:4 3:4 5:6 r:2", "4:4 6:4 4:6 r:2", "3:4 5:4 0:6 r:2"])),
    ],
    "rumba": [
        ("Market Morning", ("5:maj 0:maj 7:7 0:maj", ["r:2 5:2 7:2 10:4 7:4 r:2", "r:2 4:2 7:2 9:4 7:4 r:2", "r:2 4:2 6:2 8:4 10:4 r:2", "9:4 7:2 4:2 7:6 r:2"]),
         ("0:maj 5:maj 7:7 5:maj", ["4:4 2:2 4:6 r:4", "5:4 3:2 5:6 r:4", "6:4 4:2 1:6 r:4", "3:4 5:2 7:6 r:4"])),
        ("Long Way Round", ("2:m7 5:maj 0:maj 7:7", ["r:2 8:2 7:2 5:6 r:4", "r:2 7:2 5:2 3:6 r:4", "r:2 4:2 7:2 9:6 r:4", "8:4 6:4 4:6 r:2"]),
         ("0:maj 9:min 2:m7 7:7", ["2:3 4:3 2:2 r:8", "2:3 5:3 2:2 r:8", "3:3 5:3 7:4 r:6", "6:4 4:4 r:8"])),
    ],
    "medieval": [
        ("Thread and Needle", ("3:maj 10:maj 0:min 0:min", ["4:4 6:4 9:4 6:4", "8:4 6:4 3:4 6:4", "7:4 4:2 6:2 7:4 4:4", "4:2 3:2 2:4 0:8"]),
         ("0:min 10:maj 0:min 7:min", ["0:4 4:4 4:2 3:2 2:4", "1:4 3:4 3:2 2:2 1:4", "0:4 2:4 4:4 7:4", "6:4 4:4 4:8"])),
        ("Oxcart", ("5:maj 0:min 10:maj 0:min", ["5:4 7:2 5:2 3:4 5:4", "4:4 7:4 4:8", "6:4 8:2 6:2 3:4 6:4", "7:4 6:2 4:2 7:8"]),
         ("0:min 0:min 10:maj 0:min", ["0:2 2:2 4:4 4:2 2:2 4:4", "7:4 6:2 4:2 2:8", "3:2 1:2 6:4 3:4 1:4", "2:4 1:2 0:2 0:8"])),
    ],
    "powermetal": [
        ("Iron Commit", ("8:maj 10:maj 0:min 0:min", ["7:6 7:2 9:8", "8:6 8:2 10:8", "11:4 9:4 7:4 9:4", "11:12 r:4"]),
         ("0:min 8:maj 10:maj 7:maj", ["4:4 2:4 4:8", "5:4 2:4 5:8", "6:4 3:4 6:8", "6:4 8:4 4:8"])),
        ("Banner Road", ("5:min 8:maj 0:min 7:maj", ["7:4 5:4 10:8", "9:4 7:4 5:8", "7:4 9:4 11:8", "8:4 6:4 4:8"]),
         ("0:min 10:maj 8:maj 7:maj", ["0:2 0:2 2:4 4:8", "1:2 1:2 3:4 6:8", "2:2 2:2 5:4 7:8", "6:4 8:4 4:8"])),
    ],
    "fighter": [
        ("Round One", ("8:5 10:5 0:5 7:5", ["7:3 7:3 9:2 5:4 7:4", "8:3 8:3 10:2 6:4 8:4", "9:3 7:3 4:2 7:4 9:4", "11:4 8:4 r:8"]),
         ("0:5 5:5 8:5 7:5", ["0:2 0:1 0:2 r:1 2:2 4:4 r:4", "3:2 3:1 3:2 r:1 5:2 3:4 r:4", "5:2 5:1 5:2 r:1 7:2 5:4 r:4", "4:4 6:4 4:4 r:4"])),
        ("Last Credit", ("5:5 0:5 8:5 10:5", ["10:4 7:2 10:2 12:4 10:4", "11:4 9:2 7:2 4:8", "7:4 9:2 7:2 5:8", "8:4 6:4 10:8"]),
         ("0:5 3:5 10:5 8:5", ["0:3 2:3 4:2 r:8", "2:3 4:3 6:2 r:8", "1:3 3:3 6:2 r:8", "2:3 0:3 5:6 r:4"])),
    ],
    "garage": [
        ("Night Bus Refund", ("8:maj9 10:add9 0:m9 5:m9", ["r:3 7:3 9:2 r:1 7:3 4:4", "r:3 8:3 10:2 r:1 8:3 6:4", "r:3 9:3 7:2 r:1 6:3 4:4", "3:3 5:3 4:2 r:8"]),
         ("0:m9 5:m9 8:maj9 10:add9", ["r:6 4:2 6:3 4:5", "r:6 3:2 5:3 3:5", "r:6 2:2 4:3 2:5", "r:6 1:2 3:3 6:5"])),
        ("Receipts", ("5:m9 10:add9 3:maj9 8:maj9", ["7:2 r:1 5:3 7:2 r:8", "8:2 r:1 6:3 8:2 r:8", "9:2 r:1 8:3 6:2 4:4 r:4", "4:3 5:3 7:2 r:8"]),
         ("0:m9 10:add9 5:m9 8:maj9", ["4:3 2:3 0:2 r:8", "3:3 1:3 -1:2 r:8", "2:3 3:3 5:2 r:8", "4:3 2:3 4:6 r:4"])),
    ],
    "lofi": [
        ("Rain Check", ("5:maj9 4:m9 2:m9 0:maj9", ["r:2 9:4 7:2 5:6 r:2", "r:2 8:4 6:2 4:6 r:2", "r:2 7:4 5:2 3:6 r:2", "2:4 4:4 6:6 r:2"]),
         ("0:maj9 9:m9 2:m9 7:13", ["r:4 4:4 2:4 r:4", "r:4 5:4 2:4 r:4", "r:4 3:4 5:4 r:4", "r:4 6:4 4:4 r:4"])),
        ("Second Mug", ("2:m9 7:13 0:maj9 9:m9", ["5:3 7:3 8:6 r:4", "9:3 8:3 6:6 r:4", "7:3 6:3 4:6 r:4", "4:3 2:3 5:6 r:4"]),
         ("0:6/9 4:m9 5:maj9 7:sus4", ["2:6 4:4 r:6", "4:6 6:4 r:6", "5:6 7:4 r:6", "4:6 1:4 r:6"])),
    ],
    "jazz": [
        ("Blue Ticket", ("2:m9 7:13 0:maj9 0:6/9", ["r:2 5:2 7:4 8:2 7:4 r:2", "9:4 8:2 6:2 4:6 r:2", "6:2 4:2 2:4 4:2 6:6", "8:2 7:2 5:2 4:6 r:4"]),
         ("0:maj9 9:m9 2:m9 7:13", ["4:4 2:2 4:2 6:6 r:2", "7:4 5:2 2:2 4:6 r:2", "3:4 5:2 7:2 8:6 r:2", "9:4 6:4 4:6 r:2"])),
        ("Corner Table", ("5:maj9 4:m9 2:m9 7:13", ["9:6 7:2 4:6 r:2", "8:6 6:2 4:6 r:2", "7:6 5:2 3:6 r:2", "6:4 8:4 4:6 r:2"]),
         ("0:maj9 5:maj9 4:m9 9:m9", ["2:2 4:2 6:4 4:6 r:2", "2:2 4:2 5:4 7:6 r:2", "1:2 2:2 4:4 6:6 r:2", "4:2 2:2 7:4 5:6 r:2"])),
    ],
    # One loop turns under a whole house track, so both strains share its chords.
    "deephouse": [
        ("After the Stand-up", ("0:min 0:min 10:maj 8:maj", ["r:2 4:2 4:2 2:5 r:5", "r:2 4:2 4:2 7:5 r:5", "r:2 3:2 3:2 1:5 r:5", "r:2 2:2 2:2 0:5 r:5"]),
         ("0:min 0:min 10:maj 8:maj", ["r:8 2:2 0:5 r:1", "r:16", "r:8 1:2 -1:5 r:1", "r:16"])),
        ("Low Light", ("0:min 8:maj 3:maj 10:maj", ["r:2 7:2 7:2 4:5 r:5", "r:2 7:2 7:2 5:5 r:5", "r:2 6:2 6:2 4:5 r:5", "r:2 6:2 3:2 1:5 r:5"]),
         ("0:min 8:maj 3:maj 10:maj", ["r:4 0:2 2:5 r:5", "r:4 0:2 2:5 r:5", "r:4 2:2 4:5 r:5", "r:4 1:2 3:5 r:5"])),
    ],
}


def strain(written):
    """(chords, bars) as a progression of (semitones, quality) and notes of (bar, sixteenth, length, degree)."""
    chords, bars = written
    notes = []
    for k, text in enumerate(bars):
        at = 0
        for item in text.split():
            degree, _, length = item.partition(":")
            if degree != "r":
                notes.append((k, at, int(length), int(degree)))
            at += int(length)
        if at != 16:
            raise ValueError(f"bar {k + 1} of {bars} is {at} sixteenths, not 16")
    return [(int(root), quality) for root, _, quality in (c.partition(":") for c in chords.split())], notes


def pick_tune(name, style):
    """The songbook tune of this name, or None."""
    return next((t for t in TUNES.get(style, []) if t[0].lower() == name.lower()), None)


def chord_tones(root, quality, scale):
    """The scale degrees (0 to 6) a tune can rest on over this chord: its root, third and fifth."""
    third = 5 if quality.startswith("sus4") else 7 if quality == "5" else 3 if quality.replace("funk", "")[:3] != "maj" and quality.replace("funk", "")[:1] == "m" else 4
    return {k for k, step in enumerate(scale) if (step - root) % 12 in (0, third, 7)}


def near(degree, tones):
    """The chord tone nearest to a degree, in any octave; the upper one on a tie."""
    return min((d for d in range(degree - 6, degree + 7) if d % 7 in tones), key=lambda d: (abs(d - degree), -d))


def parse(bar):
    """A bar as its rhythm, (sixteenth, length) for each note, and its line, in steps from its first note."""
    notes = strain(("0:maj", [bar]))[1]
    return [(at, n) for _, at, n, _ in notes], [d - notes[0][3] for *_, d in notes]


def stretch(line, count):
    """The same shape over another number of notes."""
    if count < 2 or len(line) < 2:
        return line[:1] * count
    return [line[round(i * (len(line) - 1) / (count - 1))] for i in range(count)]


def draft(book, part, rnd, scale, middle, chords):
    """One strain: a motif said three times over moving chords, then a last bar that closes it. The motif's rhythm, its
    shape and the closing bar come from different places in the songbook, so the parts are proven and the whole is new."""
    def bars_of(songs):
        return [[b for b in t[part][1] if any(not n.startswith("r") for n in b.split())] for t in songs]
    # Rhythm belongs to a style; the shape of a line does not, so that may come from anywhere in the book.
    bars, shapes = bars_of(book), bars_of([t for songs in TUNES.values() for t in songs])
    said, close, line, fall = (rnd.choice(rnd.choice(bars)[:3]), rnd.choice(bars)[-1], rnd.choice(rnd.choice(shapes)[:3]), rnd.choice(shapes)[-1])
    rhythm, shape = parse(said)[0], parse(line)[1]
    if rnd.random() < 0.3:
        shape = [-d for d in shape]
    long = [i for i, (_, n) in enumerate(rhythm) if n >= 4 and n % 2 == 0]
    if long and rnd.random() < 0.5:  # a held note may split into a pair
        i = rnd.choice(long)
        at, n = rhythm[i]
        cut = rnd.choice((n // 2, n - 2))
        rhythm[i:i + 1] = [(at, cut), (at + cut, n - cut)]
    answer = parse(rnd.choice(rnd.choice(bars)[:3]))[0] if rnd.random() < 0.35 else rhythm  # the third bar may turn a corner
    start, climb = middle + rnd.randint(-2, 2), rnd.choice((-1, 0, 1, 1, 2))
    notes = []
    for k, (root, quality) in enumerate(chords):
        beats, steps = (rhythm, shape) if k < 2 else (answer, shape) if k == 2 else (parse(close)[0], parse(fall)[1])
        tones = chord_tones(root, quality, scale)
        first = near(start + (climb * k if k < 3 else rnd.choice((0, climb))), tones)
        for i, ((at, n), step) in enumerate(zip(beats, stretch(steps, len(beats)))):
            d = first + step
            if at % 8 == 0 or n >= 4 or (k == 3 and i == len(beats) - 1):
                d = near(d, tones)
            notes.append((k, at, n, d))
    return notes


def awkward(notes, middle):
    """How far a strain is from something a person hums after one hearing. Lower is better."""
    line = [d for *_, d in notes]
    moves = [b - a for a, b in zip(line, line[1:])]
    top = max(line)
    peaks = [k for k, _, _, d in notes if d == top]
    cost = 3.0 * sum(abs(m) > 5 for m in moves) + 1.5 * sum(abs(a) >= 3 and abs(b) >= 3 for a, b in zip(moves, moves[1:]))
    cost += 1.2 * sum(a == b == 0 for a, b in zip(moves, moves[1:])) + 0.7 * abs(top - min(line) - 7)
    cost += 1.5 * max(0, len(peaks) - 2) + 1.0 * (not {1, 2} & set(peaks)) + 1.5 * (not any(abs(m) >= 2 for m in moves[:4]))
    cost += 1.0 * max(0, top - middle - 6)
    return cost + 4.0 * (len(set(line)) < 4) + 0.4 * abs(sum(line) / len(line) - middle)


def compose(style, seed, scale):
    """A new tune in this style, shaped like the songbook's: (chords, notes) for the hook and for the verse. None for a
    style with no songbook. The same seed always writes the same tune."""
    book = TUNES.get(style)
    if not book:
        return None
    rnd, out = random.Random(seed), []
    house = rnd.choice(book)
    for part in (1, 2):
        # House turns one loop, so both strains take its chords from one song.
        chords = strain((house if style == "deephouse" else rnd.choice(book))[part])[0]
        lines = [d for t in book for *_, d in strain(t[part])[1]]
        middle = round(sum(lines) / len(lines))
        out.append((chords, min((draft(book, part, rnd, scale, middle, chords) for _ in range(16)), key=lambda n: awkward(n, middle))))
    return out
