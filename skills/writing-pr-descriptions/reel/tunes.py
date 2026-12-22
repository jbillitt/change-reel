# The songbook: hooks and verses written by hand, which about three reels in four play; the generator writes the rest.
# A random tune can be correct and still be nobody's favourite, so the part a viewer hums is composed.
# A strain is (chords, four bars). Chords are "semitones above the key:quality". A bar is "degree:sixteenths ..." adding
# to 16, on the style's own scale: 0 is the key note, 7 its octave, r a rest. Hooks start away from the home chord so
# they arrive with a lift, and long notes sit on chord tones. Rests are where the narration goes.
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


def pick_tune(style, draw, name=""):
    """The reel's written tune, or None for a generated one. draw is a number from 0 to 1; name asks for one tune."""
    book = TUNES.get(style, [])
    if name:
        return next((t for t in book if t[0].lower() == name.lower()), None)
    k = int(draw * len(book) / 0.75) if book else 0
    return book[k] if k < len(book) else None
