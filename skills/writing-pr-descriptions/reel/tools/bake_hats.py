"""Cut the hats from the cast's own skulls, as garments the renderer fits like any other (native/assets/people/wear).

    python bake_hats.py <makehuman data folder> <asset pack folder> <out folder> [--just cap,crown]

Run bake_people.py first. Each hat is measured from the average head and every point is tied to the scalp under it, so it
refits each person. Pictures and reliefs (felt, twill, knit, stitching) are painted here in metres. All of it is our own work.
"""
import json
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

from bake_people import JUST, OUT, PEOPLE, Pack, body_faces, joints, quantised, shape, srgb

TAU = 2 * np.pi
rad = np.radians
MEAN = np.mean([shape(p) for p in PEOPLE.values()], 0)
AT, TIPS = joints(MEAN)
EYE = np.array(TIPS["eye.L"])
HEAD = AT[4]
# The middle of the skull, level with the temples: every hat is measured from here. Angle 0 faces forwards.
MID = np.array([0, EYE[1] + .028, HEAD[2] + .010])
_t, _, _p = body_faces()
_t = _t[_p == 0]
SCALP = _t[MEAN[_t][:, :, 1].min(1) > EYE[1] - .03]


def ease(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
def bump(x, w): return np.exp(-(x / w) ** 2)
def turn_of(a): return (a + np.pi) % TAU - np.pi


def cast(d):
    """Where rays from the middle of the skull first meet the skin: the triangle, its shares and the distance."""
    a, b, c = (MEAN[SCALP[:, k]] - MID for k in range(3))
    e1, e2 = b - a, c - a
    tri, share, far = np.zeros(len(d), int), np.zeros((len(d), 3)), np.zeros(len(d))
    for i in range(0, len(d), 2000):
        q = d[i:i + 2000, None]
        h = np.cross(q, e2[None]); det = (e1 * h).sum(2); det = np.where(abs(det) < 1e-14, 1e-14, det)
        u = (-a * h).sum(2) / det
        w = np.cross(-a, e1)[None]; v = (q * w).sum(2) / det; t = (e2 * w).sum(2) / det
        ok = (u > -1e-5) & (v > -1e-5) & (u + v < 1 + 1e-5) & (t > .02)
        t = np.where(ok, t, 9); k = t.argmin(1); n = np.arange(len(k))
        assert (t[n, k] < 9).all(), "a ray missed the head"
        tri[i:i + 2000], far[i:i + 2000] = k, t[n, k]
        share[i:i + 2000] = np.stack([1 - u[n, k] - v[n, k], u[n, k], v[n, k]], 1)
    return tri, share, far


def towards(a, e): return np.stack([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)], -1)


# The smoothed skull: distance from the middle by angle (2 degrees) and elevation (from -20 to 90).
_A, _E = np.meshgrid(np.arange(0, 360, 2), np.linspace(-20, 90, 56))
_raw = cast(towards(rad(_A), rad(_E)).reshape(-1, 3))[2].reshape(_A.shape)
_soft = gaussian_filter1d(gaussian_filter1d(_raw, 4, axis=1, mode="wrap"), 2, axis=0, mode="nearest")


def skull(a, e):
    a, e = np.broadcast_arrays(np.asarray(a, float), np.asarray(e, float))
    if not a.ndim: return skull(a[None], e[None])[0]
    return map_coordinates(np.pad(_soft, ((0, 0), (0, 1)), mode="wrap"), [np.clip((np.degrees(e) + 20) / 2, 0, 55), (np.degrees(a) % 360) / 2], order=1, mode="nearest")


class Line:
    """The plane a hat sits on, by its height over the eyes at the forehead and at the back of the head."""
    def __init__(self, front, back):
        self.front, self.back = front, back
        self.slope = (front - back) / .186
        self.mid = (front + back) / 2 - (MID[1] - EYE[1])
        self.up = np.array([0, 1, -self.slope]) / np.hypot(1, self.slope)
        self.ahead = np.array([0, self.slope, 1]) / np.hypot(1, self.slope)
        self.centre = MID + [0, self.mid, 0]
    def rise(self, a):
        """The elevation at which the plane meets the skull."""
        a = np.asarray(a, float); e = np.zeros_like(a)
        for _ in range(30): r = skull(a, e); e = e * .5 + .5 * np.arcsin(np.clip((self.mid + self.slope * r * np.cos(e) * np.cos(a)) / r, -.9, .9))
        return e
    def ring(self, a, clear=0.0):
        """The head's outline on the plane, `clear` metres off the skin."""
        e = self.rise(a); d = towards(a, e); r = skull(a, e)[..., None]
        flat = np.stack([np.sin(a), np.zeros_like(a), np.cos(a)], -1)
        return MID + d * r + flat * np.asarray(clear)[..., None]
    def under(self):
        return [round(float(self.mid + MID[1] - HEAD[1] - self.slope * (MID[2] - HEAD[2])), 5), round(float(self.slope), 5)]


# ---------- paint ----------
def noise(p, size, seed=0):
    """Smooth noise in space, -1 to 1, with lumps `size` metres across."""
    q = p / size + 100 + seed * 17.31; i = np.floor(q).astype(np.int64); f = q - i; f = f * f * (3 - 2 * f); out = 0
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1]); k = i + o
        h = (k[..., 0] * 73856093 ^ k[..., 1] * 19349663 ^ k[..., 2] * 83492791 ^ seed * 2654435) & 0x7fffffff
        h = (h * 1103515245 + 12345) & 0x7fffffff; h = ((h ^ h >> 13) * 1274126177) & 0x7fffffff
        out = out + (h % 65536 / 32767.5 - 1) * np.prod(np.where(o, f, 1 - f), -1)
    return out


def stitch(off, along, gap=.0034, wide=.00055):
    """A row of thread: `off` metres to the side of the seam and `along` it. Returns its height, 0 to 1."""
    return bump(off, wide) * ease(1.6 - abs(((along / gap) % 1) - .5) * 4.2)


def felt(p): return .00005 * noise(p, .0011, 1) + .00009 * noise(p, .0035, 2), 1 + .035 * noise(p, .0014, 3) + .05 * noise(p, .02, 4)


def twill(p, x, y):
    w = np.sin((x + y) / .0019 * TAU)
    return .00004 * w + .00004 * noise(p, .0014, 5), 1 + .03 * w + .04 * noise(p, .0016, 6) + .035 * noise(p, .03, 7)


class Hat:
    def __init__(self, line, size=1024): self.line, self.sheets, self.size = line, [], size
    def sheet(self, p, box, paint=None, region=0, tie=None):
        """A grid of points (rows, columns, 3), its box in the picture (x0, y0, x1, y1) and how to paint it."""
        self.sheets.append((np.asarray(p, float), box, paint or (lambda g: felt(g.p)), region, tie))
        return self


class Ground:
    """A sheet's pixels: positions in space, the grid's own 0 to 1 coordinates, and metres across and down."""
    def __init__(self, p, w, h, pad):
        j, i = np.meshgrid((np.arange(w + 2 * pad) - pad + .5) / w, (np.arange(h + 2 * pad) - pad + .5) / h)
        self.u, self.v = j, i
        at = lambda a: np.stack([map_coordinates(a[..., k], [np.clip(i, 0, 1) * (p.shape[0] - 1), np.clip(j, 0, 1) * (p.shape[1] - 1)], order=1) for k in range(3)], -1)
        self.p = at(p)
        self.dx = np.linalg.norm(np.gradient(self.p, axis=1), axis=-1); self.dy = np.linalg.norm(np.gradient(self.p, axis=0), axis=-1)
        # Past the edge the grid repeats its last point, so the sizes there come from inside.
        fill = lambda d: np.pad(d[pad + 1:-pad - 1, pad + 1:-pad - 1], pad + 1, mode="edge")
        self.dx, self.dy = np.maximum(fill(self.dx), 2e-5), np.maximum(fill(self.dy), 2e-5)
        self.x, self.y = np.cumsum(self.dx, 1), np.cumsum(self.dy, 0)
        self.wide, self.long = self.dx[:, pad:-pad].sum(1, keepdims=True), self.dy[pad:-pad].sum(0, keepdims=True)


def bake(name, hat):
    n = hat.size; grey = np.full((n, n, 3), .5); relief = np.zeros((n, n, 3)); relief[..., 2] = 1
    pos, uv, tris, region, tie, count = [], [], [], [], [], 0
    for p, (x0, y0, x1, y1), paint, r, bind in hat.sheets:
        V, U = p.shape[0] - 1, p.shape[1] - 1; pad = 3
        px = [int(round(q * n)) for q in (x0, y0, x1, y1)]; w, h = px[2] - px[0] - 2 * pad, px[3] - px[1] - 2 * pad
        g = Ground(p, w, h, pad); out = paint(g); high, shade = out[:2]; colour = out[2] if len(out) > 2 else np.array([.55, .55, .55])
        high, shade = np.broadcast_to(high, g.u.shape), np.broadcast_to(shade, g.u.shape)
        sx, sy = np.gradient(high, axis=1) / g.dx, np.gradient(high, axis=0) / g.dy
        nn = np.stack([-sx, sy, np.ones_like(sx)], -1); nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
        # Hollows gather dust and lose light.
        hollow = np.clip((gaussian_filter(high, 2.5) - high) / .0006, -.5, 1)
        slot = np.s_[px[1]:px[3], px[0]:px[2]]
        grey[slot] = np.clip(colour * (shade * (1 - .22 * hollow))[..., None], .01, .98); relief[slot] = nn
        jj, ii = np.meshgrid(np.arange(U + 1) / U, np.arange(V + 1) / V)
        uv.append(np.stack([(px[0] + pad + jj * w) / n, (px[1] + pad + ii * h) / n], -1).reshape(-1, 2))
        a = (np.arange(V)[:, None] * (U + 1) + np.arange(U)).ravel() + count
        t = np.concatenate([np.stack([a, a + U + 1, a + 1], 1), np.stack([a + 1, a + U + 1, a + U + 2], 1)])
        flat = p.reshape(-1, 3); q = flat[t - count]
        t = t[np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 1e-11]
        pos.append(flat); tris.append(t); region.append(np.full(len(t), r, np.uint8)); tie.append(np.broadcast_to(p if bind is None else bind, p.shape).reshape(-1, 3)); count += len(flat)
    pos, uv, tris, region, tie = map(np.concatenate, (pos, uv, tris, region, tie))
    _, first, weld = np.unique(np.round(pos, 6), axis=0, return_index=True, return_inverse=True)
    weld = weld.ravel(); at, tie = pos[first], tie[first]
    # Tie each point to the scalp under it; what hangs below the hat's line hangs from the line.
    d = tie - MID; a = np.arctan2(d[:, 0], d[:, 2]); e = np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2]))
    if hat.line: e = np.maximum(e, hat.line.rise(a))
    tri, share, far = cast(towards(a, np.maximum(e, rad(-8))))
    refs = SCALP[tri]; off = at - (MEAN[refs] * share[..., None]).sum(1)
    pack = Pack(); size = lambda i, j, k: float(abs(MEAN[i, k] - MEAN[j, k]))
    pack.head["fit"] = [(5399, 11998, size(5399, 11998, 0)), (791, 881, size(791, 881, 1)), (962, 5320, size(962, 5320, 2))]
    pack.head["stiff"] = True
    pack.add("refs", refs.astype(np.uint16)); quantised(pack, "bary", share[:, :2]); quantised(pack, "off", off)
    pack.add("uv", np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)); pack.add("vertex", weld.astype(np.uint16)); pack.add("index", tris.astype(np.uint16)); pack.add("region", region)
    pack.add("hides", np.zeros((0, 2), np.uint16))
    assert len(pos) < 65536, (name, len(pos))
    pack.save(OUT / f"wear/{name}.bin")
    Image.fromarray((grey * 255 + .5).astype(np.uint8)).save(OUT / f"wear/{name}.webp", "WEBP", quality=82, method=6)
    Image.fromarray(np.clip(relief * 127.5 + 128, 0, 255).astype(np.uint8)).save(OUT / f"wear/{name}_relief.webp", "WEBP", quality=84, method=6)
    entry = {"kind": "hat", "triangles": len(tris), "picture": f"wear/{name}", "relief": f"wear/{name}_relief", "dye": {}}
    if hat.line: entry["under"] = hat.line.under()
    for r in sorted({s[3] for s in hat.sheets}):
        px = np.concatenate([grey[int(b[1] * n) + 3:int(b[3] * n) - 3, int(b[0] * n) + 3:int(b[2] * n) - 3].reshape(-1, 3) for _, b, _, q, _ in hat.sheets if q == r])
        entry["dye"][str(r)] = [round(float(x), 4) for x in srgb(px).mean(0)]
    return name, entry


# ---------- shapes ----------
def round_(n): return np.linspace(0, TAU, n + 1)


def tube(path, rx, ry, n=14, up=(0, 1, 0)):
    """A soft-cornered rod along a path; rx and ry are half its width and height, by point."""
    path = np.asarray(path, float); t = np.gradient(path, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True)
    up = np.broadcast_to(np.asarray(up, float), path.shape); x = np.cross(up, t); x /= np.linalg.norm(x, axis=1, keepdims=True); y = np.cross(t, x)
    a = round_(n); sq = lambda v: np.sign(v) * abs(v) ** .7
    rx, ry = (np.broadcast_to(r, len(path))[:, None, None] for r in (rx, ry))
    return path[:, None] + x[:, None] * sq(np.cos(a))[None, :, None] * rx + y[:, None] * sq(np.sin(a))[None, :, None] * ry


def blob(at, size, x=(1, 0, 0), y=(0, 1, 0), z=(0, 0, 1), n=20, power=1.0):
    e, a = np.meshgrid(np.linspace(-np.pi / 2, np.pi / 2, n // 2 + 1), round_(n), indexing="ij"); s = lambda v: np.sign(v) * abs(v) ** power
    q = np.stack([s(np.cos(e)) * s(np.cos(a)), s(np.sin(e)), s(np.cos(e)) * s(np.sin(a))], -1) * size
    return np.asarray(at) + q @ np.array([x, y, z], float)


def around(ring, line, k, h, shift=0.0):
    """A row of a crown: the ring scaled about the hat's axis by k, h metres up it."""
    c = line.centre; return c + (ring - c) * np.asarray(k)[..., None] + line.up * np.asarray(h)[..., None] + shift


def brim(ring, line, a, wide, lift, thick=.0026, rows=13):
    """Both faces and the rounded edge of a brim, from the crown outwards and back underneath."""
    out = ring - line.centre; out -= line.up * (out @ line.up)[..., None]; out /= np.linalg.norm(out, axis=-1, keepdims=True)
    s = np.linspace(0, 1, rows); turn = np.linspace(0, np.pi, 6)[1:-1]
    top = [(ring + out * (wide * q)[..., None] + line.up * lift(q)[..., None]) for q in s]
    edge = [top[-1] + out * (np.sin(b) * thick / 2) + line.up * ((np.cos(b) - 1) * thick / 2) for b in turn]
    return np.stack(top + edge + [p - line.up * thick for p in top[::-1]])


def strip(rows): return np.stack(rows)


def ribbon(ring, line, h0, h1, k, thick=.0014):
    """A band round a crown with a soft edge; k(h) is the crown's own scale at that height."""
    out = ring - line.centre; out /= np.linalg.norm(out, axis=-1, keepdims=True)
    hs = [(h0, 0), (h0 + .0006, .8)] + [(h0 + .0012 + (h1 - h0 - .0024) * q, 1) for q in np.linspace(0, 1, 5)] + [(h1 - .0006, .8), (h1, 0)]
    return np.stack([around(ring, line, k(h), np.full(ring.shape[:-1], h)) + out * (thick * o + .0002) for h, o in hs])


def grosgrain(g): w = np.sin(g.u * g.wide / .0014 * TAU); return .00008 * w + .0001 * bump(abs(g.v - .5) - .46, .012), 1 + .05 * w + .03 * noise(g.p, .002, 8)


def cap():
    line = Line(.052, -.004); H = Hat(line); a = round_(144); ring = line.rise(a); front = lambda t: np.exp(-(turn_of(t) / rad(52)) ** 2)
    seams = rad(np.arange(0, 360, 60))
    def crown(v, clear=.0045):
        e = ring + (np.pi / 2 - ring) * v
        near = np.min([abs(turn_of(a - s)) for s in seams], 0) * .085 * np.cos(e)
        loft = clear + .0125 * front(a) * np.sin(np.pi * min(1, v * 1.15)) ** .8 + .0075 * ease(v * 1.2) - .0011 * bump(near, .0035) * np.sin(np.pi * v) ** .4
        return MID + towards(a, e) * (skull(a, e) + loft)[:, None]
    vs = np.linspace(0, 1, 34) ** .92
    body = [crown(v) for v in vs]
    hem = [crown(0, .0036) - line.up * .0012, crown(0, .0026) - line.up * .0010]
    def cloth(g):
        h, s = twill(g.p, g.x, g.y); t = g.u * TAU; v = np.clip(g.v, 0, 1) ** .92; wide = .5 * np.cos(np.clip(v * 1.45, 0, 1.5)) * g.u
        for q in np.append(seams, TAU):
            off = (t - q) * .088 * np.cos(np.clip(v * 1.5, 0, 1.5))
            h = h - .0007 * bump(off, .0007); s = s - .16 * bump(off, .0007)
            for side in (-.0042, .0042): w = stitch(off - side, g.y); h, s = h + .00035 * w, s + .10 * w - .05 * bump(off - side, .0012)
        # Sewn eyelets, one a panel.
        for q in seams + rad(30):
            d = np.hypot((t - q) * .088 * np.cos(np.clip(v * 1.5, 0, 1.5)), (v - .66) * .125)
            h = h + .0006 * bump(d - .0034, .0011); s = np.where(d < .0022, .12, s + .06 * bump(d - .0034, .001))
        low = v * .13; w = stitch(low - .006, g.x); return h + .0003 * w, s + .08 * w
    H.sheet(strip(hem[::-1] + body), (0, 0, 1, .56), cloth)
    # The sweatband inside, and the lining above it.
    H.sheet(strip([hem[1]] + [crown(v, .0022) for v in np.linspace(.01, 1, 12)]), (0, .56, 1, .64), lambda g: (.0002 * stitch(g.v - .3, g.x, wide=.01), .8 + .03 * noise(g.p, .002, 9)), 1)
    # The bill: carried forward from the crown, bowed across and dropping a little.
    t = np.linspace(-1, 1, 61); b = t * rad(66); e = line.rise(b); root = MID + towards(b, e) * (skull(b, e) + .0052)[:, None]
    reach = .077 * (1 - abs(t) ** 2.7) ** .62
    def bill(s, y=0.0):
        p = root.copy(); ahead = reach * s; p[:, 0] *= 1 + .10 * s * (1 - abs(t) ** 6); p += line.ahead * ahead[:, None]
        p[:, 1] += y - .20 * ahead - 1.7 * (p[:, 0] ** 2) * ease(s * 1.4) - 1.1 * ahead ** 2
        return p
    s = np.linspace(0, 1, 15); edge = [bill(1) + line.ahead * (.0015 * np.sin(q) * (reach > .001)[:, None]) + [0, .0015 * (np.cos(q) - 1), 0] for q in np.linspace(0, np.pi, 6)[1:-1]]
    def peak(g):
        h, w = twill(g.p, g.x, g.y); d = np.where(g.v < .5, g.v, 1 - g.v) / (14 / 32)
        for q in np.linspace(.16, .94, 7): k = stitch((d - q) * .071 * np.clip(1 - abs(g.u * 2 - 1) ** 2.7, .05, 1) ** .62, g.x); h, w = h + .00035 * k, w + .07 * k
        return h, w
    H.sheet(strip([bill(q) for q in s] + edge + [bill(q, -.003) for q in s[::-1]]), (0, .64, .8, 1), peak, tie=np.broadcast_to(root, (len(s) * 2 + 4, 61, 3)))
    top = body[-1][0]; H.sheet(blob(top + [0, .0006, 0], [.0075, .0042, .0075]), (.8, .64, 1, .8), lambda g: felt(g.p))
    return H


def beanie():
    line = Line(.046, -.012); H = Hat(line); a = round_(120); ring = line.rise(a); ribs = 34
    def at(v, clear):
        e = ring + (np.pi / 2 - ring) * v
        slack = .010 * ease((v - .3) / .5) + .012 * ease((v - .55) / .4) * (.5 - .5 * np.cos(a)) + .0016 * np.sin(3 * a + 5 * v) * ease(v * 2) * (1 - v)
        p = MID + towards(a, e) * (skull(a, e) + clear + slack)[:, None]
        return p
    def knit(rows, up=1):
        def f(g):
            # Two plain, two purl: raised ribs of interlocked loops.
            c = g.u * ribs; rib = ease(.5 + 1.3 * np.sin(c * TAU)); cx = (c * 4) % 1 - .5; cy = (g.v * rows + up * abs(cx) * .9) % 1 - .5
            loop = np.sqrt(np.clip(1 - (cy / .5) ** 2, 0, 1)) * np.sqrt(np.clip(1 - (abs(abs(cx) - .25) / .27) ** 2, 0, 1))
            return .0011 * rib + .00075 * loop * (.45 + .55 * rib), .66 + .24 * loop + .14 * rib + .04 * noise(g.p, .004, 11)
        return f
    H.sheet(strip([at(v, .0040) for v in np.linspace(0, 1, 34) ** .95]), (0, 0, 1, .60), knit(46))
    # The turned-up cuff, thick and a little proud.
    tall = .36; prof = [(0.0, .0035), (-.018, .0062), (-.012, .0090), (.02, .0104)] + [(q, .0108) for q in np.linspace(.06, tall - .04, 9)] + [(tall - .012, .0100), (tall, .0078), (tall - .004, .0050)]
    H.sheet(strip([at(v, c) - (line.up * .0 if v >= 0 else 0) for v, c in prof]), (0, .60, 1, .96), knit(17, -1), 1)
    return H


def crease_top(ring, line, a, H0, k0, k1, dents, rows=20):
    """A blocked felt crown: a wall leaning in, a soft shoulder, and a top pressed into a crease."""
    c = line.centre; side = np.array([1., 0, 0]); out = []
    prof = [(k0 + (k1 - k0) * ease(q) , H0 * q) for q in np.linspace(0, .86, rows)] + [(k1 * (1 - .012 - .05 * q * q), H0 * (.86 + .14 * np.sin(q * np.pi / 2))) for q in np.linspace(.15, 1, 7)] + [(k1 * .945 * q, H0) for q in np.linspace(.94, 0, 16)]
    for k, h in prof:
        p = around(ring, line, np.full(len(a), k), np.full(len(a), h)); q = p - c
        out.append(c + dents(q[:, 0], (q @ line.ahead), h, k, q))
    return strip(out)


def cowboy():
    line = Line(.046, .012); H = Hat(line); a = round_(120); ring = line.ring(a, .0050); T = .118
    def dents(x, z, h, k, q):
        p = q.copy(); near = ease((h - .045) / .06)
        # Long crease along the top, then a thumb's dent either side at the front.
        gutter = .030 * np.exp(-(x / .024) ** 2) * (1 - ease((abs(z + .004) - .060) / .035)) * ease((h - T * .9) / (T * .1))
        p -= line.up * gutter[:, None]
        pinch = near * np.exp(-((z - .052) / .030) ** 2) * (1 - np.exp(-(x / .02) ** 2)); p[:, 0] -= np.sign(x) * .0150 * pinch
        p += line.up * (.007 * near * np.clip(z / .08, -1, 1))[:, None]
        return p
    top = crease_top(ring, line, a, T, 1.0, .80, dents)
    H.sheet(top, (0, 0, 1, .46))
    c, sn = np.cos(a), np.sin(a); wide = .088 - .010 * abs(sn) ** 2
    lift = lambda s: .052 * abs(sn) ** 2.4 * s ** 1.8 - .016 * abs(c) ** 3 * s ** 1.4 + .004 * s
    def edge(g):
        h, w = felt(g.p); d = np.where(g.v < .5, g.v, 1 - g.v)
        for q in (.355, .375): k = stitch((d - q) * .20, g.x, .004); h, w = h + .0002 * k, w - .10 * k
        return h, w
    H.sheet(brim(ring, line, a, wide, lift), (0, .46, 1, .80), edge)
    k = lambda h: 1 + (.80 - 1) * ease(h / T)
    def leather(g):
        h, w = .00015 * noise(g.p, .002, 12), 1 + .08 * noise(g.p, .004, 13)
        for q in (.14, .86): s = stitch((g.v - q) * .016, g.x, .004); h, w = h + .0002 * s, w + .5 * s
        return h, w
    H.sheet(ribbon(ring, line, .0015, .0165, k, .0018), (0, .80, 1, .88), leather, 1)
    # A small silver buckle at the left, and the sweatband.
    i = 90; p = ribbon(ring, line, .0015, .0165, k, .0030)[4, i]; o = p - line.centre; o -= line.up * (o @ line.up); o /= np.linalg.norm(o); f = np.cross(line.up, o)
    H.sheet(blob(p, [.0085, .0085, .0016], f, line.up, o, power=.45), (.0, .88, .12, 1), lambda g: (.0002 * np.sin(g.u * 60), .9 + .1 * np.sin(g.u * 60), np.array([.8, .8, .78])), 2)
    H.sheet(strip([around(ring, line, np.full(len(a), q), np.full(len(a), h)) for q, h in ((.99, -.0026), (.982, .004), (.975, .03))]), (.12, .88, 1, 1), leather, 1)
    return H


def top():
    line = Line(.050, .018); H = Hat(line); a = round_(128); ring = line.ring(a, .0050); T = .132
    k = lambda h: 1 - .045 * np.sin(np.pi * np.clip(h / T, 0, 1) * .8) + .055 * ease((h / T - .45) / .55)
    prof = [(k(h), h) for h in np.linspace(0, T - .003, 26)] + [(k(T) - .004, T - .001), (k(T) - .016, T)] + [(k(T) * q, T + .0025 * (1 - q * q)) for q in np.linspace(.94, 0, 9)]
    def plush(g):
        # Silk plush, brushed round the crown.
        q = g.p * [1, 1, 1]; w = noise(np.stack([g.u * 40, g.y / .0016, q[..., 0] * 0], -1), 1.0, 14)
        return .00004 * w, 1 + .07 * w + .10 * np.sin(g.u * TAU * 2 + 1) * .5
    H.sheet(strip([around(ring, line, np.full(len(a), q), np.full(len(a), h)) for q, h in prof]), (0, 0, 1, .52), plush)
    sn = abs(np.sin(a)); lift = lambda s: .020 * sn ** 2 * s ** 2 - .006 * (1 - sn ** 2) * s ** 1.5
    def bound(g): h, w = plush(g); d = np.where(g.v < .5, g.v, 1 - g.v); q = ease((d - .345) / .02); r = np.sin(g.u * g.wide / .0014 * TAU); return h + q * (.0005 + .00005 * r), w * (1 - .15 * q) + .03 * q * r
    H.sheet(brim(ring, line, a, .046 - .004 * sn, lift, .0030), (0, .52, 1, .78), bound)
    H.sheet(ribbon(ring, line, .001, .036, k), (0, .78, 1, .92), grosgrain, 1)
    # The flat bow at the side.
    i = 96; p = ribbon(ring, line, .001, .036, k, .0026)[4, i]; o = p - line.centre; o -= line.up * (o @ line.up); o /= np.linalg.norm(o); f = np.cross(line.up, o)
    for q, w in ((-.0135, .012), (.0135, .012), (0, .0045)): H.sheet(blob(p + f * q - o * (.0012 if w > .01 else 0) - o * q * q * 5, [w, .0125 if w > .01 else .0135, .0024], f, line.up, o, power=.5), (0, .92, .4, 1), grosgrain, 1)
    H.sheet(strip([around(ring, line, np.full(len(a), q), np.full(len(a), h)) for q, h in ((.99, -.003), (.982, .004), (.975, .03))]), (.4, .92, 1, 1), lambda g: (.0002 * noise(g.p, .003, 15), .5), 1)
    return H


def wizard():
    line = Line(.046, .004); H = Hat(line); a = round_(120); ring = line.ring(a, .0050); T = .33; c = line.centre; rows = []
    axis, at, lean = np.array([0, 0, 0.]), 0.0, -line.slope
    for i, u in enumerate(np.linspace(0, 1, 74)):
        # The point sags back and to one side, with a crumple at each bend.
        bend = lean - .75 * ease((u - .34) / .3) - .55 * ease((u - .72) / .2); tilt = .22 * ease((u - .40) / .35) - .5 * ease((u - .74) / .2)
        way = np.array([np.sin(tilt), np.cos(bend) * np.cos(tilt), np.sin(bend) * np.cos(tilt)]);
        if i: axis = axis + way * (T / 73)
        k = (1 - u) ** .92 * .97 + .03 * (u < .999)
        fold = sum(A * bump(u - q - .018 * np.sin(a + s), .017) * (.55 + .45 * np.cos(a - s)) for q, A, s in ((.30, .10, 2.6), (.40, .15, 3.4), (.50, .17, 2.9), (.60, .15, 3.7), (.72, .22, 3.0), (.82, .16, 3.5)))
        dip = sum(A * bump(u - q - .018 * np.sin(a + s), .020) for q, A, s in ((.35, .05, 2.6), (.45, .07, 3.4), (.55, .08, 2.9), (.66, .08, 3.7), (.77, .10, 3.0)))
        side = np.array([1., 0, 0]); side = side - way * (side @ way); side /= np.linalg.norm(side); ahead = np.cross(side, way)
        q = ring - c; x, z = q[:, 0], q @ line.ahead
        r = k * (1 + fold - dip)
        rows.append(c + axis + side[None] * (x * r)[:, None] + ahead[None] * (z * r)[:, None])
    def wool(g): h, w = felt(g.p); return h + .0005 * noise(g.p, .012, 16) + .0003 * noise(g.p, .006, 17), w * (1 + .06 * noise(g.p, .03, 18))
    H.sheet(strip(rows), (0, 0, 1, .56), wool)
    wave = .010 * np.sin(2 * a + .6) + .007 * np.sin(3 * a + 2.1); lift = lambda s: wave * s ** 1.5 - .012 * s ** 2
    H.sheet(brim(ring, line, a, .082 + .005 * np.sin(2 * a + 1), lift, .0030, 15), (0, .56, 1, .84), wool)
    k = lambda h: float((1 - h / T) ** .92 * .97 + .03)
    hide = lambda g: (.0002 * noise(g.p, .0022, 19), 1 + .1 * noise(g.p, .005, 20))
    H.sheet(ribbon(ring, line, .001, .026, k, .0020), (0, .84, 1, .93), hide, 1)
    p = ribbon(ring, line, .001, .026, k, .0034)[4, 0]; f = np.array([1., 0, 0])
    # A square brass buckle: four bars and a tongue.
    y = line.up; o = line.ahead
    for q, s in (((-.014, 0), (.0022, .0165)), ((.014, 0), (.0022, .0165)), ((0, .0145), (.0160, .0022)), ((0, -.0145), (.0160, .0022)), ((.002, 0), (.0125, .0014))):
        H.sheet(blob(p + f * q[0] + y * q[1] + o * .0010, [s[0], s[1], .0020], f, y, o, 14, .5), (0, .93, .3, 1), lambda g: (.0001 * noise(g.p, .002, 21), .95 + .05 * noise(g.p, .004, 22), np.array([.80, .62, .30])), 2)
    H.sheet(strip([around(ring, line, np.full(len(a), q), np.full(len(a), h)) for q, h in ((.99, -.003), (.982, .004), (.975, .03))]), (.3, .93, 1, 1), hide, 1)
    return H


def chef():
    line = Line(.050, .010); H = Hat(line); a = round_(256); ring = line.ring(a, .0045); B = .066; pleats = 32
    linen = lambda g: (.00004 * np.sin(g.x / .0016 * TAU) * np.sin(g.y / .0016 * TAU) + .00025 * noise(g.p, .010, 23), 1 + .02 * noise(g.p, .003, 24))
    def banded(g):
        h, w = linen(g);
        for q in (.10, .90): s = stitch((g.v - q) * .066, g.x); h, w = h + .0003 * s, w - .07 * s
        off = abs(g.u - .5) * .56; return h - .0008 * bump(off - .004, .0007), w - .15 * bump(off - .004, .0008)
    band = [(.985, .003), (.992, 0), (1, .0008)] + [(1 + .015 * q, B * q) for q in np.linspace(.03, .98, 12)] + [(1.012, B), (1.0, B - .001)]
    H.sheet(strip([around(ring, line, np.full(len(a), k), np.full(len(a), h)) for k, h in band]), (0, 0, 1, .30), banded)
    # The puff: gathered tight into the band, swelling out, then slumping over the top.
    prof = [(.985, B - .002, 1), (1.02, B + .002, 1), (1.09, B + .010, 1), (1.17, B + .021, .95), (1.25, B + .034, .85), (1.31, B + .048, .74), (1.345, B + .062, .62), (1.34, B + .076, .52), (1.30, B + .088, .46), (1.22, B + .097, .42), (1.11, B + .103, .40), (.98, B + .105, .40), (.82, B + .103, .42), (.64, B + .099, .46), (.45, B + .096, .50), (.27, B + .095, .50), (.12, B + .096, .4), (0, B + .097, 0)]
    t = np.linspace(0, len(prof) - 1, 52); pr = np.array([[np.interp(t, range(len(prof)), [p[i] for p in prof])] for i in range(3)])[:, 0]; pr = gaussian_filter1d(pr, 1.2, axis=1, mode="nearest"); pr[0, -1] = 0
    drift = np.array([.2, 0, -1.]); rows = []; phase = .35 * np.sin(3 * a + 1) + .25 * np.sin(5 * a)
    for i, (k, h, f) in enumerate(pr.T):
        wave = abs(np.sin((a * pleats + phase * (1 + i / 20)) / 2)) ** .7 - .6; go = i / 51
        base = around(ring, line, np.full(len(a), k), np.full(len(a), h)); lump = noise(base, .045, 25) * .007 * ease(go * 2) * (k > .02)
        r = np.where(k > .02, 1 + (.052 * f * wave + lump / .085), 1)
        sag = ease((h - B) / .1)
        rows.append(line.centre + (base - line.centre) * 1 + (base - line.centre - line.up * h) * (r - 1)[:, None] + line.up * (lump * .8 - .012 * sag * ease(.5 - .5 * np.cos(a - np.pi)))[:, None] + drift * .014 * sag)
    rows[-1][:] = rows[-1].mean(0)
    H.sheet(strip(rows), (0, .30, 1, .94), lambda g: (linen(g)[0] + .0005 * noise(g.p, .014, 26), linen(g)[1]))
    H.sheet(strip([around(ring, line, np.full(len(a), q), np.full(len(a), h)) for q, h in ((.985, .003), (.975, .03))]), (0, .94, 1, 1), linen)
    return H


def hard_hat():
    line = Line(.050, .018); H = Hat(line); a = round_(144); ring = line.ring(a, .019); T = .108; c = line.centre
    smooth = lambda g: (.000012 * noise(g.p, .003, 27), 1 + .012 * noise(g.p, .02, 28) - .05 * (noise(g.p, .007, 29) > .62))
    def shell(q):
        # q runs from the rim to the top; three ridges are pressed along the shell.
        k, h = np.cos(q * np.pi / 2) ** .72, T * np.sin(q * np.pi / 2) ** .94
        p = around(ring, line, np.full(len(a), max(k, 0)), np.full(len(a), h)); x = p[:, 0]; go = ease((h - .034) / .03)
        rise = go * (.0042 * np.exp(-(abs(x) / .0085) ** 4) + .0030 * np.exp(-(abs(abs(x) - .027) / .0055) ** 4)); o = p - (c + line.up * .02); o /= np.linalg.norm(o, axis=1, keepdims=True)
        return p + o * rise[:, None]
    H.sheet(strip([shell(q) for q in np.linspace(0, 1, 44)]), (0, 0, 1, .56), smooth)
    # Rain gutter all round, drawn out into a short peak.
    t = turn_of(a); peak = np.clip(np.cos(np.clip(t / rad(62), -1, 1) * np.pi / 2), 0, 1) ** .8
    wide = .0075 + .040 * peak; lift = lambda s: (.0035 * (s ** 3) - .008 * s ** 1.3 * peak - .012 * s * peak * np.sin(t) ** 2)
    H.sheet(brim(ring, line, a, wide, lift, .0030, 11), (0, .56, 1, .78), smooth)
    inner = line.ring(a, .0050)
    web = lambda g: (.0002 * np.sin(g.x / .0024 * TAU) * np.sin(g.y / .0024 * TAU), 1 + .08 * noise(g.p, .003, 30))
    H.sheet(strip([around(inner, line, np.full(len(a), k), np.full(len(a), h)) for k, h in ((1, .024), (1.012, .022), (1.014, -.004), (1.0, -.008), (.985, -.006), (.98, .02))]), (0, .78, 1, .88), web, 1)
    H.sheet(strip([around(ring, line, np.full(len(a), max(.0, np.cos(q * np.pi / 2) ** .72) * .975), np.full(len(a), T * .97 * np.sin(q * np.pi / 2) ** .94 - .002)) for q in np.linspace(0, 1, 14)]), (0, .88, 1, .96), smooth)
    # The badge plate over the peak.
    p = shell(.24)[0]; o = line.ahead + line.up * .28; o /= np.linalg.norm(o); y = np.cross(o, [1., 0, 0]); y = y if y[1] > 0 else -y
    H.sheet(blob(p, [.0170, .0105, .0016], [1., 0, 0], y, o, 24, .35), (0, .96, .5, 1), lambda g: (0 * g.u, 1.0 + 0 * g.u), 2)
    return H


def crown():
    line = Line(.068, .034); H = Hat(line); points = 8; a = round_(384); ring = line.ring(a, .0085)
    c = line.centre; out = ring - c; out -= line.up * (out @ line.up)[:, None]; out /= np.linalg.norm(out, axis=1, keepdims=True)
    at = abs(turn_of(a * points)) / np.pi
    # Tall leaves with a waist, low points between them.
    leaf = .040 * np.clip(1 - at / .52, 0, 1) ** 1.0 * (1 + .55 * bump(at - .20, .13)); low = .014 * np.clip(1 - (1 - at) / .30, 0, 1) ** 1.3
    high = .027 + leaf + low + .003 * np.cos(at * np.pi)
    row = lambda q, o: c + (ring - c) + line.up * (high * q)[:, None] + out * (o + .010 * (high * q / .07) ** 1.6)[:, None]
    qs = np.linspace(0, 1, 22)
    face = [row(0, -.0010), row(0, .0002)] + [row(q, .0008) for q in qs] + [row(1.0, -.0004)] + [row(q, -.0016) for q in qs[::-1]] + [row(0, -.0010)]
    def gold(g):
        t = abs(turn_of(g.u * TAU * points)) / np.pi; q = np.where(g.v < .5, g.v * 2, 2 - g.v * 2); hi = np.interp(g.u, a / TAU, high) * q
        # Chased scrollwork between two beaded rims.
        s = g.u * g.wide; bead = lambda y: .0010 * np.sqrt(np.clip(1 - ((hi - y) / .0017) ** 2, 0, 1)) * (.35 + .65 * abs(np.sin(s / .0034 * np.pi)))
        curl = np.sin(s / .0085 * TAU + 2.2 * np.sin((hi - .014) / .010 * np.pi)); chased = .00035 * ease(.5 + 2 * curl) * bump(hi - .014, .0065)
        h = bead(.0035) + bead(.0245) + chased + .00004 * noise(g.p, .0016, 31); return h, .92 + 90 * h + .05 * noise(g.p, .012, 32), np.array([.80, .60, .26])
    H.sheet(strip(face), (0, 0, 1, .5), gold)
    ball = lambda g: (0 * g.u, 1.0 + 0 * g.u, np.array([.86, .70, .36]))
    # Pearls on the leaves, claw-set stones round the band.
    f = line.up
    for i in range(points):
        j = int(round(i * 384 / points)); m = int(round((i + .5) * 384 / points)); s = np.cross(f, out[j]); w = np.cross(f, out[m])
        H.sheet(blob(row(1, 0)[j] + f * .0032, [.0040] * 3, n=16), (0, .5, .12, .56), lambda g: (0 * g.u, 1.0 + 0 * g.u, np.array([.86, .84, .80])), 1)
        H.sheet(blob(row(1, 0)[m] + f * .0018, [.0022] * 3, n=10), (.12, .5, .2, .56), ball)
        for n, d, z, q in ((j, s, [.0062, .0078, .0036], 2), (m, w, [.0046, .0046, .0030], 3)):
            y = c + (ring - c)[n] + f * .014 + out[n] * .0016
            H.sheet(blob(y - out[n] * .0004, [z[0] + .0016, z[1] + .0016, .0021], d, f, out[n], 18, .8), (.2, .5, .32, .56), ball)
            H.sheet(blob(y, z, d, f, out[n], 14, .72), ((.32, .5, .44, .56) if q == 2 else (.44, .5, .56, .56)), lambda g: (0 * g.u, 1.0 + 0 * g.u), q)
    # The velvet cap, puffed in soft gores.
    b = round_(96); r2 = line.rise(b)
    puff = lambda v: MID + towards(b, r2 + (np.pi / 2 - r2) * v) * (skull(b, r2 + (np.pi / 2 - r2) * v) + .0030 + (.013 + .004 * abs(np.sin(b * 4))) * ease((v - .34) / .34))[:, None]
    H.sheet(strip([puff(v) for v in np.linspace(0.0, 1, 22)]), (0, .56, 1, 1), lambda g: (.00012 * noise(g.p, .0012, 33) + .0006 * noise(g.p, .012, 34), 1 + .10 * noise(g.p, .010, 35)), 4)
    return H


def helm():
    """A crusader's great helm: plates over the whole head, riveted, with a sight and breaths."""
    H = Hat(None); a = round_(160); t = turn_of(a); foot, crown_ = EYE[1] - .150, EYE[1] + .130
    # The outline that clears the face, ears and nose, drawn to a slight keel at the front.
    half, ahead, behind = .0980, .1330, .1130; mid = np.array([0, 0, HEAD[2] + .012])
    p0 = np.stack([np.sin(a) * half * (1 - .06 * bump(t, .5)), 0 * a, np.cos(a) * np.where(np.cos(a) > 0, ahead, behind)], -1); p0[:, 2] += .007 * bump(t, .16)
    def row(y, k, o=0.0): return mid + p0 * k + p0 / np.linalg.norm(p0, axis=1, keepdims=True) * o + [0, y, 0]
    size = lambda y: 1.0 - .13 * ease((y - EYE[1] - .01) / .12) + .05 * ease((EYE[1] - .07 - y) / .09)
    ys = np.linspace(foot, crown_, 34); wall = [row(foot, size(foot), -.002)] + [row(y, size(y), .0022 * (y > EYE[1] - .012)) for y in ys]
    lid = [row(crown_ + .010 * np.sin(q * np.pi / 2) + .006 * q, size(crown_) * k) for q, k in ((.2, .985), (.5, .95), (.8, .88), (1, .78), (1.15, .6), (1.25, .4), (1.3, .2), (1.32, 0))]
    beat = lambda p: .00030 * noise(p, .014, 36) + .00003 * noise(p, .0015, 37)
    def plate(g):
        th = (g.u * TAU + np.pi) % TAU - np.pi; y = np.interp(g.v * 41, np.arange(42), np.r_[foot, ys, np.full(7, crown_ + .02)]) - EYE[1]; s = th * .115
        h = beat(g.p); w = .92 + .10 * noise(g.p, .03, 38) - .10 * np.clip(noise(g.p, .008, 39), 0, 1); on = g.v * 41 < 34.5
        # Where one plate laps the next, and the rivets that hold them.
        h = h - .0012 * bump(y + .012, .0012); w = w - .35 * bump(y + .0135, .0016)
        for yy in (-.005, .112, -.140):
            d = np.hypot((s + .0105) % .021 - .0105, y - yy); h = h + .0012 * np.sqrt(np.clip(1 - (d / .0030) ** 2, 0, 1)) * on; w = w - .25 * bump(d - .0034, .0009) * on
        # The sight: a long slot either side of the nose bar. The breaths: drilled rows on the cheeks.
        slot = (abs(y - .001) < .0052) & (abs(s) > .0085) & (abs(s) < .074); lip = bump(np.maximum(abs(y - .001) - .0065, 0) + np.maximum(abs(abs(s) - .041) - .034, 0), .0022)
        h = h + .0011 * lip * ~slot; hole = np.zeros_like(slot)
        for r in range(4):
            for q in range(5): d = np.hypot(abs(s) - .024 - .0105 * q - .005 * (r % 2), y + .050 + .0125 * r); hole |= d < .0026; w = w - .15 * bump(d - .0030, .0012)
        return h, np.where(slot | hole, .015, w), np.array([.62, .64, .67])
    H.sheet(strip(wall + lid), (0, 0, 1, .66), plate)
    brass = lambda g: (beat(g.p) + .0011 * np.sqrt(np.clip(1 - (np.hypot((g.y + .008) % .024 - .012, (g.u - .5) * .020) / .0027) ** 2, 0, 1)), .95 + .08 * noise(g.p, .01, 40), np.array([.76, .58, .28]))
    # The cross: a bar down the keel and a bar under and over the sight.
    b = np.linspace(-1, 1, 13); pick = lambda y, x, o: np.stack([np.interp(x, s_, row(y, size(y), o)[order][:, k]) for k in range(3)], -1)
    order = np.argsort(t[:-1]); s_ = t[:-1][order] * .115
    def bar(y0, y1, wide, n=20):
        rows = []
        for y in np.linspace(y0, y1, n):
            o = np.array([.0022] + [.0046] * 11 + [.0022]); x = b * wide * (1 + .9 * bump(y - y1, .012) + .9 * bump(y - y0, .012)); ring = np.stack([np.stack([np.interp(q, s_, row(y, size(y), oo)[:-1][order][:, k]) for k in range(3)]) for q, oo in zip(x, o)]); rows.append(ring)
        return np.stack(rows)
    H.sheet(bar(EYE[1] - .138, EYE[1] + .118, .0068, 36), (0, .66, .2, 1), brass, 1)
    for y in (.0125, -.0105):
        rows = [np.stack([np.stack([np.interp(q, s_, row(EYE[1] + .001 + y + w, size(EYE[1] + y + w), oo)[:-1][order][:, k]) for k in range(3)]) for q in np.linspace(-.082, .082, 60)]) for w, oo in ((-.0036, .0022), (-.0030, .0046), (.0030, .0046), (.0036, .0022))]
        H.sheet(np.stack(rows), (.2, .66, .8, .72), lambda g: (beat(g.p), .95 + .08 * noise(g.p, .01, 41), np.array([.76, .58, .28])), 1)
    H.sheet(strip([row(y, size(y) * .97) for y in np.linspace(foot, crown_ - .01, 10)]), (.2, .72, 1, 1), lambda g: (0 * g.u, .12 + 0 * g.u), 2)
    return H


def headset():
    H = Hat(None); ear = np.array([.0800, EYE[1] - .008, HEAD[2] - .004])
    grain = lambda g: (.00006 * noise(g.p, .0011, 42), 1 + .03 * noise(g.p, .002, 43)); pad = lambda g: (.0002 * noise(g.p, .004, 44), 1 + .06 * noise(g.p, .006, 45))
    # The band follows the skull over the top, padded beneath.
    q = np.linspace(-1, 1, 61); up = np.array([0, 1., 0]); reach = lambda c: np.stack([MID + towards(np.where(x < 0, -np.pi / 2, np.pi / 2), rad(90 - 84 * abs(x))) * (skull(np.where(x < 0, -np.pi / 2, np.pi / 2), rad(90 - 84 * abs(x))) + c + .004 * abs(x)) for x in q])
    arc = reach(.0150); arc[:, 2] += -.010 + .004 * q * q; arc = gaussian_filter1d(arc, 1.5, axis=0, mode="nearest"); out = arc - MID; out /= np.linalg.norm(out, axis=1, keepdims=True)
    H.sheet(tube(arc, .0125 - .003 * abs(q) ** 3, .0021, 18, out), (0, 0, 1, .2), grain)
    m = abs(q) < .62; H.sheet(tube(arc[m] - out[m] * .0052, .0110, .0044 * np.clip((1 - (q[m] / .63) ** 8), .1, 1), 18, out[m]), (0, .2, 1, .4), pad, 1)
    for s in (-1, 1):
        o = np.array([s, 0, 0.]); e = ear * [s, 1, 1]; f = np.array([0, 0, 1.]); tip = arc[0 if s < 0 else -1]
        H.sheet(blob(e + o * .0045, [.0235, .0305, .0095], f, up, o, 32, .62), (0, .4, .4, .7), pad, 1)
        H.sheet(blob(e + o * .0165, [.0245, .0315, .0100], f, up, o, 32, .60), (.4, .4, .8, .7), lambda g: (grain(g)[0] - .0006 * bump(np.hypot((g.p[..., 2] - ear[2]) / .0245, (g.p[..., 1] - ear[1]) / .0315) - .72, .03), 1.0 + 0 * g.u))
        H.sheet(blob(e + o * .0262, [.0135, .0175, .0022], f, up, o, 24, .8), (.8, .4, 1, .55), grain, 2)
        # The yoke that joins band and cup.
        H.sheet(tube(np.stack([tip + (e + o * .0215 + up * .016 - tip) * k + o * .003 * np.sin(k * np.pi) for k in np.linspace(-.12, 1, 14)]), .0065, .0022, 14, o), (.8, .55, 1, .7), grain)
    # The microphone, from the left cup round to the corner of the mouth.
    k = np.linspace(0, 1, 30); e = ear + [.0205, -.014, .010]; mouth = np.array([.034, EYE[1] - .072, EYE[2] + .036]); bow = np.array([.092, EYE[1] - .062, EYE[2] - .010])
    arm = (1 - k)[:, None] ** 2 * e + (2 * k * (1 - k))[:, None] * bow + (k ** 2)[:, None] * mouth
    H.sheet(tube(arm, .0021, .0021, 10), (0, .7, .5, .8), grain)
    way = arm[-1] - arm[-3]; way /= np.linalg.norm(way); side = np.cross(way, up); side /= np.linalg.norm(side)
    H.sheet(blob(mouth + way * .004, [.0068, .0068, .0105], side, np.cross(side, way), way, 20, .9), (.5, .7, .8, .9), lambda g: (.0003 * noise(g.p, .0011, 46), 1 + .2 * noise(g.p, .0012, 47)), 1)
    return H


HATS = {"cap": cap, "beanie": beanie, "cowboy": cowboy, "top": top, "wizard": wizard, "chef": chef, "hard-hat": hard_hat, "crown": crown, "helm": helm, "headset": headset}

if __name__ == "__main__":
    index = json.loads((OUT / "wear.json").read_text(encoding="utf8"))
    for name, cut in HATS.items():
        if not JUST or name in JUST: index.update([bake(name, cut())])
    (OUT / "wear.json").write_text(json.dumps(dict(sorted(index.items())), indent=0), encoding="utf8")
