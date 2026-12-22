"""Bake MakeHuman's CC0 people into the compact files the renderer reads (native/assets/people).

    python bake_people.py <makehuman data folder> <asset pack folder> <out folder> [--only shapes|wear|skins]

Needs numpy and Pillow. Only run it to change the cast: the baked files are committed. Assets come from
github.com/makehumancommunity/makehuman (CC0 base mesh, targets, rig weights) and the CC0 asset packs at
static.makehumancommunity.org. A file whose own header carries another licence is refused, whatever its pack says.
"""
import json
import re
import struct
import sys
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

LANCZOS = Image.Resampling.LANCZOS
DATA, PACKS, OUT = map(Path, sys.argv[1:4])
ONLY = sys.argv[sys.argv.index("--only") + 1] if "--only" in sys.argv else None
JUST = sys.argv[sys.argv.index("--just") + 1].split(",") if "--just" in sys.argv else None
NV = 19158
HEIGHT = 1.766  # every person stands this tall in the rig; the cast scales them to their own height

# ---------- the rig ----------
SIDE = ["clav", "upper", "fore", "wrist", "hand"] + [f"{f}{k}" for f in ("thumb", "index", "middle", "ring", "little") for k in (1, 2, 3)] + ["thigh", "shin", "foot", "toe"]
JOINTS = ["hips", "spine", "chest", "neck", "head"] + [f"{n}.{s}" for s in "LR" for n in SIDE]
AT = {n: i for i, n in enumerate(JOINTS)}


def joint_of(bone):
    name, _, side = bone.partition(".")
    if re.match(r"(root|pelvis|spine05)", name): return "hips"
    if name in ("spine04", "spine03"): return "spine"
    if name in ("spine02", "spine01", "breast"): return "chest"
    if name in ("neck01", "neck02", "neck03"): return "neck"
    for pat, to in (("clavicle|shoulder", "clav"), ("upperarm", "upper"), ("lowerarm01", "fore"), ("lowerarm02", "wrist"),
                    ("wrist|metacarpal", "hand"), ("upperleg", "thigh"), ("lowerleg", "shin"), ("foot", "foot"), ("toe", "toe")):
        if re.match(pat, name): return f"{to}.{side}"
    m = re.match(r"finger(\d)-(\d)", name)
    if m: return f"{['thumb', 'index', 'middle', 'ring', 'little'][int(m[1]) - 1]}{m[2]}.{side}"
    return "head"


# ---------- the base mesh ----------
def read_obj(path):
    v, t, faces, group, groups = [], [], [], "", []
    for line in open(path, encoding="utf8", errors="replace"):
        s = line.split()
        if not s: continue
        if s[0] == "v": v.append([float(x) for x in s[1:4]])
        elif s[0] == "vt": t.append([float(x) for x in s[1:3]])
        elif s[0] == "g": group = s[1] if len(s) > 1 else ""
        elif s[0] == "f":
            q = [p.split("/") for p in s[1:]]
            faces.append([(int(p[0]) - 1, int(p[1]) - 1 if len(p) > 1 and p[1] else 0) for p in q])
            groups.append(group)
    return np.array(v), np.array(t) if t else np.zeros((1, 2)), faces, groups


BASE, UV, FACES, GROUPS = read_obj(DATA / "3dobjs/base.obj")
SKEL = json.loads((DATA / "rigs/default.mhskel").read_text(encoding="utf8"))
_targets = {}


def target(name):
    if name not in _targets:
        d = np.zeros((NV, 3))
        for line in open(DATA / "targets" / f"{name}.target", encoding="utf8", errors="replace"):
            s = line.split()
            if len(s) == 4 and s[0][0] != "#": d[int(s[0])] = [float(x) for x in s[1:]]
        _targets[name] = d
    return _targets[name]


def weights():
    w = np.zeros((NV, len(JOINTS)))
    for bone, pairs in json.loads((DATA / "rigs/default_weights.mhw").read_text(encoding="utf8"))["weights"].items():
        j = AT[joint_of(bone)]
        for i, x in pairs:
            if i < NV: w[i, j] += x
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


# ---------- the cast ----------
# sex 0 woman to 1 man; age 0 = 25 to 1 = 90; race is (European, African, Asian) parts; muscle and weight -1 to 1.
# `skin` names a skin texture; `height` is the person's own height in metres; the rest are feature morphs.
def person(sex, age, race, skin, height, muscle=0.0, weight=0.0, ideal=0.35, **features):
    return dict(sex=sex, age=age, race=race, skin=skin, height=height, muscle=muscle, weight=weight, ideal=ideal, features=features)


F = lambda **k: k
PEOPLE = {
    # women
    "iris": person(0, .06, (1, 0, 0), "young_caucasian_female", 1.68, 0, -.35, head_oval=.7, nose_point_up=.35, nose_scale_horiz_decr=.3, mouth_scale_horiz_incr=.25, chin_width_decr=.25),
    "ama": person(0, .1, (0, 1, 0), "young_african_female", 1.70, .1, -.1, head_diamond=.4, cheek_bones_incr=.4, mouth_upperlip_volume_incr=.2, nose_scale_vert_decr=.2),
    "mei": person(0, .12, (0, 0, 1), "young_asian_female", 1.62, 0, -.3, head_round=.45, nose_scale_depth_decr=.15, chin_height_decr=.2, eyes_scale_incr=.2),
    "priya": person(0, .16, (.55, .25, .2), "indian_female", 1.63, 0, .05, head_oval=.4, nose_hump_incr=.25, nose_point_down=.2, eyes_scale_incr=.35, mouth_lowerlip_volume_incr=.3),
    "joan": person(0, .45, (1, 0, 0), "middleage_caucasian_female", 1.66, -.2, .45, ideal=0, head_square=.35, neck_double_incr=.4, cheek_volume_incr=.3, nose_width3_incr=.3),
    "zola": person(0, .42, (.1, .9, 0), "middleage_african_female", 1.69, 0, .4, head_round=.35, cheek_volume_incr=.35, mouth_scale_horiz_incr=.3, chin_prominent_incr=.2),
    "ruth": person(0, .82, (1, 0, 0), "old_caucasian_female", 1.60, -.4, .1, ideal=0, head_oval=.3, nose_scale_vert_incr=.3, nose_point_down=.25, mouth_upperlip_height_decr=.4),
    "hana": person(0, .5, (.15, 0, .85), "middleage_asian_female", 1.60, -.1, .1, head_oval=.3, cheek_bones_incr=.35, mouth_scale_horiz_decr=.15, eyes_eyefold_angle_down=.3),
    "nora": person(0, .08, (1, 0, 0), "ginger_female", 1.74, .2, 0, head_rectangular=.35, chin_prominent_incr=.25, nose_hump_incr=.2, mouth_scale_horiz_incr=.35, eyes_scale_decr=.1),
    # men
    "tom": person(1, .08, (1, 0, 0), "young_caucasian_male", 1.80, .1, -.2, head_rectangular=.45, chin_prominent_incr=.3, nose_scale_vert_incr=.2, nose_hump_incr=.25),
    "kofi": person(1, .12, (0, 1, 0), "young_african_male", 1.82, .35, -.05, head_oval=.4, chin_width_incr=.25, cheek_bones_incr=.3, nose_scale_horiz_decr=.15),
    "jun": person(1, .12, (0, 0, 1), "young_asian_male", 1.75, 0, -.3, head_oval=.45, chin_triangle=.3, cheek_bones_incr=.35, nose_scale_depth_incr=.2),
    "raj": person(1, .25, (.6, .25, .15), "indian_male", 1.76, 0, .15, head_square=.3, nose_scale_depth_incr=.35, nose_point_down=.3, eyes_scale_incr=.2, chin_width_incr=.2),
    "frank": person(1, .48, (1, 0, 0), "middleage_caucasian_male", 1.79, -.1, .6, ideal=0, head_square=.5, neck_double_incr=.6, nose_volume_incr=.45, cheek_volume_incr=.35, stomach_tone_decr=.5),
    "amos": person(1, .5, (.05, .95, 0), "middleage_african_male", 1.80, .2, .25, head_square=.35, cheek_volume_incr=.15, mouth_laugh_lines_in=.4, nose_volume_incr=.2),
    "walt": person(1, .85, (1, 0, 0), "old_caucasian_male", 1.75, -.35, 0, ideal=0, head_rectangular=.4, nose_scale_vert_incr=.4, nose_hump_incr=.4, ears_scale_incr=.5, mouth_upperlip_height_decr=.3, cheek_inner_decr=.3),
    "marco": person(1, .3, (.85, .1, .05), "tanned_male", 1.78, .25, .1, head_triangular=.35, chin_prominent_incr=.4, chin_cleft_incr=.5, nose_hump_incr=.4, nose_scale_vert_incr=.15, eyebrows_trans_down=.4),
    "kenji": person(1, .6, (.1, 0, .9), "middleage_asian_male", 1.72, -.1, .2, head_round=.35, cheek_volume_incr=.25, nose_volume_incr=.2, eyes_bag_incr=.5),
    # not people, and proud of it
    "orc": person(1, .35, (.4, .5, .1), "orc", 1.86, .9, .55, ideal=0, head_square=1, chin_prognathism_incr=1, chin_jaw_drop_incr=.5, chin_width_incr=1, nose_volume_incr=1, nose_curve_concave=.8, nose_point_up=.8, nose_scale_horiz_incr=.9,
                  ears_shape_pointed=1, ears_scale_incr=1, ears_wing_incr=.7, eyebrows_trans_down=1, forehead_nubian_decr=1, mouth_scale_horiz_incr=.7, mouth_lowerlip_volume_incr=.8, eyes_scale_decr=.4),
    "visitor": person(.45, .02, (.2, .1, .7), "visitor", 1.60, -.9, -.95, ideal=0, head_invertedtriangular=1, head_scale_vert_incr=.6, head_scale_horiz_incr=.8, eyes_scale_incr=2.3, eyes_corner2_up=1.2, nose_volume_decr=1, nose_scale_depth_decr=1.1, nose_scale_vert_decr=.7,
                      mouth_scale_horiz_decr=.9, mouth_lowerlip_volume_decr=.8, mouth_upperlip_volume_decr=.8, chin_width_decr=1, chin_triangle=.7, ears_scale_decr=1.2, forehead_nubian_incr=1, neck_scale_horiz_decr=.8, cheek_volume_decr=.8),
}
FOLDERS = ["nose", "head", "mouth", "neck", "chin", "cheek", "eyes", "ears", "forehead", "eyebrows", "stomach", "torso", "hip"]


def feature(name):
    """A feature morph by its short name; one-sided morphs (l-, r-) are applied to both sides."""
    folder = name.split("_")[0]
    file = name.replace("_", "-")
    if (DATA / f"targets/{folder}/{file}.target").exists(): return target(f"{folder}/{file}")
    one = {"eyes": "eye", "ears": "ear"}.get(folder, folder) + file[len(folder):]
    return target(f"{folder}/l-{one}") + target(f"{folder}/r-{one}")


def shape(p):
    v = BASE.copy()
    ages = [("young", 1 - p["age"]), ("old", p["age"])]
    sexes = [("female", 1 - p["sex"]), ("male", p["sex"])]
    axis = lambda x, what: [(f"average{what}", 1 - abs(x)), (f"{'max' if x > 0 else 'min'}{what}", abs(x))]
    for sex, a in sexes:
        for age, b in ages:
            if a * b <= 0: continue
            for race, c in zip(("caucasian", "african", "asian"), p["race"]):
                if c: v += a * b * c * target(f"macrodetails/{race}-{sex}-{age}")
            for mu, c in axis(p["muscle"], "muscle"):
                for we, d in axis(p["weight"], "weight"):
                    k = a * b * c * d
                    if not k: continue
                    v += k * target(f"macrodetails/universal-{sex}-{age}-{mu}-{we}")
                    if p["ideal"]: v += k * p["ideal"] * target(f"macrodetails/proportions/{sex}-{age}-{mu}-{we}-idealproportions")
    for name, k in p["features"].items(): v += k * feature(name)
    feet, top = v[:13380, 1].min(), v[:13380, 1].max()
    v[:, 1] -= feet
    return v * (HEIGHT / (top - feet))


def joints(v):
    """Where each rig joint sits in this person, and the tip of the last bone of each chain."""
    at = lambda bone, end="head": v[SKEL["joints"][SKEL["bones"][bone][end]]].mean(0)
    out = {}
    out["hips"] = (at("upperleg01.L") + at("upperleg01.R")) / 2
    out["spine"], out["chest"], out["neck"], out["head"] = at("spine04"), at("spine02"), at("neck01"), at("head")
    for s in "LR":
        out[f"clav.{s}"], out[f"upper.{s}"], out[f"fore.{s}"] = at(f"clavicle.{s}"), at(f"upperarm01.{s}"), at(f"lowerarm01.{s}")
        out[f"wrist.{s}"], out[f"hand.{s}"] = at(f"lowerarm02.{s}"), at(f"wrist.{s}")
        for i, f in enumerate(("thumb", "index", "middle", "ring", "little")):
            for k in (1, 2, 3): out[f"{f}{k}.{s}"] = at(f"finger{i + 1}-{k}.{s}")
        out[f"thigh.{s}"], out[f"shin.{s}"], out[f"foot.{s}"], out[f"toe.{s}"] = at(f"upperleg01.{s}"), at(f"lowerleg01.{s}"), at(f"foot.{s}"), at(f"toe1-1.{s}")
    tips = {"knuckle.L": at("finger3-1.L"), "knuckle.R": at("finger3-1.R"), "eye.L": at("eye.L"), "eye.R": at("eye.R"), "jaw": at("jaw"), "chin": at("jaw", "tail")}
    return np.array([out[j] for j in JOINTS]), {k: [round(float(x), 5) for x in p] for k, p in tips.items()}


# ---------- expressions ----------
UNITS = ["mouth-open", "mouth-corner-puller", "mouth-depression", "mouth-pursing", "mouth-protusion", "mouth-part-later", "mouth-compression", "mouth-elevation",
         "mouth-upward-retraction", "mouth-depression-retraction", "mouth-eversion", "mouth-retraction", "nose-compression",
         "eye-left-closure", "eye-right-closure", "eye-left-opened-up", "eye-right-opened-up", "eye-left-slit", "eye-right-slit",
         "eyebrows-left-down", "eyebrows-right-down", "eyebrows-left-up", "eyebrows-right-up", "eyebrows-left-inner-up", "eyebrows-right-inner-up", "eyebrows-left-extern-up", "eyebrows-right-extern-up",
         "nose-left-elevation", "nose-right-elevation"]


def vertex_normals(v, tris):
    n = np.zeros_like(v)
    f = np.cross(v[tris[:, 1]] - v[tris[:, 0]], v[tris[:, 2]] - v[tris[:, 0]])
    for k in range(3): np.add.at(n, tris[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


class Pack:
    """Named arrays in one file: a little-endian u32 header length, a JSON header, then the deflated arrays."""
    def __init__(self): self.head, self.blob = {"arrays": {}}, b""
    def add(self, name, a):
        raw = a.astype(a.dtype.newbyteorder("<")).tobytes()
        z = zlib.compress(raw, 9)
        self.head["arrays"][name] = {"type": a.dtype.name, "shape": list(a.shape), "at": len(self.blob), "size": len(z)}
        self.blob += z
    def save(self, path):
        h = json.dumps(self.head, separators=(",", ":")).encode()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(struct.pack("<I", len(h)) + h + self.blob)
        print(f"{path.name}: {path.stat().st_size / 1e6:.2f} MB")


def quantised(pack, name, a):
    """Floats as 16-bit steps of a per-array scale; columns are stored apart, as differences, because that deflates well."""
    k = float(np.abs(a).max()) / 32767 or 1.0
    q = np.round(a / k).astype(np.int16)
    pack.add(name, np.diff(q, axis=0, prepend=np.zeros((1,) + q.shape[1:], np.int16)).astype(np.int16).T.copy())
    pack.head.setdefault("scale", {})[name] = k


def body_faces():
    tris, uvs, part = [], [], []
    names = {"body": 0, "helper-tights": 1, "helper-skirt": 2, "helper-tongue": 3}
    for f, g in zip(FACES, GROUPS):
        if g not in names: continue
        for k in range(1, len(f) - 1):
            for c in (0, k, k + 1): tris.append(f[c][0]); uvs.append(f[c][1])
            part.append(names[g])
    return np.array(tris).reshape(-1, 3), np.array(uvs).reshape(-1, 3), np.array(part)


def split(tris, uvs):
    """One render vertex per (position, uv) pair."""
    pairs = np.stack([tris.ravel(), uvs.ravel()], 1)
    uniq, inv = np.unique(pairs, axis=0, return_inverse=True)
    return uniq[:, 0], uniq[:, 1], inv.reshape(-1, 3)


def top4(w):
    i = np.argsort(-w, axis=1)[:, :4]
    x = np.take_along_axis(w, i, 1)
    q = np.round(255 * x / np.maximum(x.sum(1, keepdims=True), 1e-9)).astype(int)
    q[:, 0] += 255 - q.sum(1)
    return i.astype(np.uint8), q.astype(np.uint8)


def bake_shapes():
    pack = Pack()
    w = weights()
    tris, uvs, part = body_faces()
    shapes = {n: shape(p) for n, p in PEOPLE.items()}
    mean = np.mean(list(shapes.values()), 0)
    quantised(pack, "mean", mean)
    people = {}
    for n, v in shapes.items():
        quantised(pack, f"person:{n}", v - mean)
        j, tips = joints(v)
        p = PEOPLE[n]
        people[n] = {"joints": [[round(float(x), 5) for x in q] for q in j], "tips": tips, "skin": p["skin"], "height": p["height"], "sex": p["sex"], "age": p["age"]}
    # Heavier and slighter, as moves any person can take.
    for sex, who in ((0, "woman"), (1, "man")):
        of = lambda w: shape(person(sex, .3, (.5, .25, .25), "", 1.7, 0, w, ideal=0))
        plain = of(0)
        for name, k in (("more", .9), ("less", -.7)): quantised(pack, f"{name}:{who}", of(k) - plain)
    # The torso under the clothes is never drawn, so it is not shipped.
    c = mean[tris].mean(1)
    bare = (part == 0) & (c[:, 1] > .78) & (c[:, 1] < 1.30) & (np.abs(c[:, 0]) < .185) & ~(w[tris].sum(1)[:, [AT[f"{n}.{s}"] for s in "LR" for n in SIDE if n not in ("clav", "thigh")]].sum(1) > .9)
    keep = ~bare
    for i, name in enumerate(("body", "tights", "skirt", "tongue")):
        sel = keep & (part == i)
        v, t, idx = split(tris[sel], uvs[sel])
        pack.add(f"{name}:vertex", v.astype(np.uint16)); pack.add(f"{name}:uv", np.round(np.abs([0, 1] - np.clip(UV[t], 0, 1)) * 65535).astype(np.uint16)); pack.add(f"{name}:index", idx.astype(np.uint16))
        print(name, len(v), "vertices", len(idx), "triangles")
    i4, w4 = top4(w)
    pack.add("weight:joint", i4); pack.add("weight:part", w4)
    # Expression units, as sparse moves of position and normal on the average face.
    scale = HEIGHT / (BASE[:13380, 1].max() - BASE[:13380, 1].min())
    allt = np.concatenate([tris, np.array([[f[a][0] for a in (0, k, k + 1)] for f, g in zip(FACES, GROUPS) if g.startswith("helper") and g not in ("helper-tights", "helper-skirt", "helper-tongue", "helper-genital", "helper-hair") for k in range(1, len(f) - 1)])])
    n0 = vertex_normals(mean, allt)
    vid, uid, dp, dn = [], [], [], []
    for u, name in enumerate(UNITS):
        d = target(f"expression/units/caucasian/{name}") * scale
        e = vertex_normals(mean + d, allt) - n0
        hit = np.where((np.linalg.norm(d, axis=1) > 5e-5) | (np.linalg.norm(e, axis=1) > .02))[0]
        vid.append(hit); uid.append(np.full(len(hit), u)); dp.append(d[hit]); dn.append(e[hit])
    vid, uid = np.concatenate(vid), np.concatenate(uid)
    order = np.lexsort((uid, vid))
    pack.add("unit:vertex", vid[order].astype(np.uint16)); pack.add("unit:id", uid[order].astype(np.uint8))
    quantised(pack, "unit:move", np.concatenate(dp)[order]); quantised(pack, "unit:turn", np.concatenate(dn)[order])
    pack.head |= {"joints": JOINTS, "units": UNITS, "people": people, "vertices": NV, "height": HEIGHT}
    pack.save(OUT / "shapes.bin")
    # What the play needs to cast and place them: joints are measured from the hips.
    def facts(n):
        q = people[n]; j = dict(zip(JOINTS, np.array(q["joints"]))); hip = j["hips"]; top = shapes[n][:13380, 1].max()
        r = lambda v: [round(float(x), 4) for x in v]
        return {"sex": "woman" if q["sex"] < .5 else "man", "age": round(25 + 65 * q["age"]), "height": q["height"], "skin": q["skin"], "shoulder": r(j["upper.L"] - hip), "hip": round(float(j["thigh.L"][0]), 4),
                "head": r(j["head"] - hip), "eye": r((np.array(q["tips"]["eye.L"]) - j["head"])), "chin": r(np.array(q["tips"]["chin"]) - j["head"]), "top": round(float(top - j["head"][1]), 4)}
    (OUT / "people.json").write_text(json.dumps({"units": UNITS, "people": {n: facts(n) for n in people if n in SKINS or True}}, indent=0), encoding="utf8")
    for n in ("tom", "iris", "frank", "mei", "visitor", "orc"):
        j = dict(zip(JOINTS, people[n]["joints"])); d = lambda a, b: round(float(np.linalg.norm(np.subtract(j[a], j[b]))), 3)
        print(n, "hip", j["thigh.L"], "knee", j["shin.L"], "ankle", j["foot.L"], "shoulder", j["upper.L"], "head", j["head"], "chin", people[n]["tips"]["chin"], "eye", people[n]["tips"]["eye.L"],
              "| upper", d("upper.L", "fore.L"), "fore", d("fore.L", "hand.L"), "thigh", d("thigh.L", "shin.L"), "shin", d("shin.L", "foot.L"))


# ---------- skins, clothes and hair ----------
def picture(src, out, size, quality, square=True, keep_alpha=False):
    im = Image.open(src)
    im = im.convert("RGBA" if keep_alpha else "RGB")
    side = min(size, 2 ** int(np.log2(max(im.size))))
    im = im.resize((side, side), LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=quality, method=6, exact=False)
    return im


def srgb(c): return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def bake_skins():
    tris, uvs, part = body_faces()
    mean = np.mean([shape(p) for p in PEOPLE.values()], 0)
    c = mean[tris].mean(1)
    # Skin that clothes always cover is painted flat, so no picture here shows a bare body.
    covered = (part == 0) & (c[:, 1] > .74) & (c[:, 1] < 1.33) & (np.abs(c[:, 0]) < .2)
    def one(item):
        name, (src, tint) = item
        found = next(iter(sorted(PACKS.rglob(src))), None)
        if not found: return print("skin not fetched yet:", name, src)
        im = Image.open(found).convert("RGB").resize((2048, 2048), LANCZOS)
        if tint: im = tint(im)
        a = np.asarray(im).astype(float)
        flat = Image.new("RGB", im.size, tuple(int(x) for x in a[1000:1400, 900:1200].reshape(-1, 3).mean(0)))
        mask = Image.new("L", im.size, 0); d = ImageDraw.Draw(mask)
        for t in uvs[covered]: d.polygon([(UV[k][0] * 2048, (1 - UV[k][1]) * 2048) for k in t], fill=255, outline=255)
        im = Image.composite(flat, im, mask.filter(ImageFilter.GaussianBlur(3)))
        im.save(OUT / f"skins/{name}.webp", "WEBP", quality=90, method=4)
        print(f"skins/{name}.webp {(OUT / f'skins/{name}.webp').stat().st_size / 1e3:.0f} kB")
    (OUT / "skins").mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as pool: list(pool.map(one, SKINS.items()))


def grade(hue=(1, 1, 1), gain=1.0, flat=0.0):
    """Shift a skin picture's colour while keeping its detail."""
    def f(im):
        a = np.asarray(im).astype(float) / 255
        mean = a.reshape(-1, 3).mean(0)
        a = mean + (a - mean) * (1 - flat)
        return Image.fromarray((np.clip(a * np.array(hue) * gain, 0, 1) * 255).astype(np.uint8))
    return f


SKINS = {
    "young_caucasian_female": ("young_lightskinned_female_diffuse.png", None), "young_african_female": ("young_darkskinned_female_diffuse.png", None),
    "young_asian_female": ("young_lightskinned_female_diffuse2.png", None), "indian_female": ("young_lightskinned_female_diffuse.png", grade((.86, .73, .62), .86)),
    "middleage_caucasian_female": ("middleage_lightskinned_female_diffuse.png", None), "middleage_african_female": ("middleage_darkskinned_female_diffuse.png", None),
    "middleage_asian_female": ("middleage_lightskinned_female_diffuse2.png", None), "old_caucasian_female": ("old_lightskinned_female_diffuse.png", None),
    "ginger_female": ("young_lightskinned_female_diffuse.png", grade((1.04, .98, .95), 1.03)),
    "young_caucasian_male": ("young_lightskinned_male_diffuse.png", None), "young_african_male": ("young_darkskinned_male_diffuse.png", None),
    "young_asian_male": ("young_lightskinned_male_diffuse2.png", None), "indian_male": ("young_lightskinned_male_diffuse.png", grade((.84, .71, .6), .84)),
    "middleage_caucasian_male": ("middleage_lightskinned_male_diffuse.png", None), "middleage_african_male": ("middleage_darkskinned_male_diffuse.png", None),
    "middleage_asian_male": ("middleage_lightskinned_male_diffuse2.png", None), "old_caucasian_male": ("old_lightskinned_male_diffuse.png", None),
    "tanned_male": ("young_lightskinned_male_diffuse.png", grade((.95, .85, .76), .95)),
    "orc": ("middleage_lightskinned_male_diffuse.png", grade((.5, .72, .38), .8)), "visitor": ("young_lightskinned_female_diffuse2.png", grade((.62, .78, .76), .92, .35)),
}


def parse_mhclo(path):
    text = path.read_text(encoding="utf8", errors="replace")
    head = text.split("verts", 1)[0]
    if re.search(r"licen[cs]e", head, re.I) and not re.search(r"CC-?0|creative commons zero", head, re.I): raise ValueError(f"{path.name}: its own header does not say CC0")
    get = lambda k: (m := re.search(rf"^{k}\s+(\S+)", text, re.M)) and m[1]
    # A garment without its own reference lengths uses the head's.
    usual = {"x": ("5399", "11998", "1.48"), "y": ("791", "881", "2.3298"), "z": ("962", "5320", "1.9221")}
    found = {k: re.search(rf"^{k}_scale\s+(\S+)\s+(\S+)\s+(\S+)", text, re.M) for k in "xyz"}
    fit = [(int(a), int(b), float(c)) for k in "xyz" for a, b, c in [found[k].groups() if found[k] else usual[k]]]
    refs, bary, off, hides, mode = [], [], [], [], ""
    for line in text.splitlines():
        s = line.split()
        if not s or s[0][0] == "#": continue
        if s[0] in ("verts", "weights", "delete_verts"): mode = s[0]; continue
        if mode == "verts" and re.fullmatch(r"-?\d+", s[0]):
            if len(s) == 1: refs.append([int(s[0])] * 3); bary.append([1, 0]); off.append([0, 0, 0])
            else: refs.append([int(x) for x in s[:3]]); bary.append([float(x) for x in s[3:5]]); off.append([float(x) for x in s[6:9]])
        elif mode == "delete_verts":
            for m in re.finditer(r"(\d+)(?:\s*-\s*(\d+))?", line): hides.append((int(m[1]), int(m[2] or m[1])))
# A stray keyword inside the list (some files name the material there) does not end it.
    return get("obj_file"), get("material"), fit, np.array(refs), np.array(bary, float), np.array(off, float), hides


def components(n, faces):
    up = list(range(n))
    def root(a):
        while up[a] != a: up[a] = up[up[a]]; a = up[a]
        return a
    for f in faces:
        for b in f[1:]: up[root(f[0])] = root(b)
    return np.array([root(i) for i in range(n)])


def bake_snug(mean, index):
    """Clothes cut from the body's own surface: they fit every face and move with it."""
    tris, uvs, part = body_faces()
    body = part == 0
    near = {}
    for t in tris[body]:
        for a in t: near.setdefault(int(a), set()).update(int(b) for b in t)
    eyes = [np.array(joints(mean)[1][f"eye.{s}"]) for s in "LR"]
    def rings(n):
        seen = {int(v) for v in near for e in eyes if np.linalg.norm(mean[v] - e) < .0165}
        for _ in range(n): seen |= {b for a in seen for b in near[a]}
        return np.isin(tris, list(seen)).all(1)
    c = mean[tris].mean(1); chin = joints(mean)[1]["chin"][1]
    cuts = {"hood": body & (c[:, 1] > chin - .085) & ~rings(3) & (np.abs(c[:, 0]) < .1), "mask": body & rings(15) & ~rings(3) & (c[:, 2] > eyes[0][2] - .045) & (np.abs(c[:, 1] - eyes[0][1]) < .031),
            "socks": body & (c[:, 1] > .06) & (mean[tris].min(1)[:, 1] < .4) & (c[:, 1] < .5)}
    for name, on in cuts.items():
        ids, idx = np.unique(tris[on], return_inverse=True)
        pack = Pack(); n = len(ids); off = np.tile([0., 0., 1e-6], (n, 1))
        if name == "socks": off[:, 1] = np.minimum(.4 - mean[ids, 1], 0) / (abs(mean[791, 1] - mean[881, 1]) / 2.3298)
        pack.head["fit"] = [(5399, 11998, 1.48), (791, 881, 2.3298), (962, 5320, 1.9221)]
        pack.add("refs", np.repeat(ids[:, None], 3, 1).astype(np.uint16)); quantised(pack, "bary", np.tile([1., 0.], (n, 1))); quantised(pack, "off", off)
        pack.add("uv", np.zeros((n, 2), np.uint16)); pack.add("vertex", np.arange(n, dtype=np.uint16)); pack.add("index", idx.astype(np.uint16)); pack.add("region", np.zeros(int(on.sum()), np.uint8))
        pack.add("hides", np.zeros((0, 2), np.uint16))
        pack.save(OUT / f"wear/{name}.bin"); index[name] = {"kind": "snug", "triangles": int(on.sum())}


def bake_wear():
    index = json.loads((OUT / "wear.json").read_text(encoding="utf8")) if JUST else {}
    mean = np.mean([shape(p) for p in PEOPLE.values()], 0)
    bake_snug(mean, index)
    def one(item):
        name, w = item
        src, kind, quality = w["from"], w["kind"], w.get("quality", 80)
        path = next(iter(sorted(PACKS.rglob(f"{src}.mhclo"))), None) or next(iter(sorted((DATA).rglob(f"{src}.mhclo"))), None)
        if not path: return print("not fetched yet:", name, src)
        obj, mat, fit, refs, bary, off, hides = parse_mhclo(path)
        v, t, faces, _ = read_obj(path.parent / obj)
        assert len(v) == len(refs), (name, len(v), len(refs))
        comp = components(len(v), [[p[0] for p in f] for f in faces])
        # Regions are the garment's separate pieces, largest first, so each takes its own colour. `cut` splits a
        # one-piece outfit at the waist, and `keep` drops pieces that are not wanted.
        size = {}
        for f in faces: size[comp[f[0][0]]] = size.get(comp[f[0][0]], 0) + 1
        rank = {c: min(i, w.get("pieces", 7 if kind == "suit" else 0)) for i, (c, _) in enumerate(sorted(size.items(), key=lambda q: (-q[1], q[0])))}
        if "above" in w:
            # A level hem: the last row of vertices moves up to the line.
            unit = abs(mean[791, 1] - mean[881, 1]) / 2.3298
            high = (mean[refs][:, :, 1] * np.column_stack([bary, 1 - bary.sum(1)])).sum(1) + off[:, 1] * unit
            off[:, 1] += np.maximum(w["above"] - high, 0) / unit
        tris, uvs, region = [], [], []
        for f in faces:
            r = rank[comp[f[0][0]]]
            if "cut" in w: r = int(np.mean([v[p[0], 1] for p in f]) < w["cut"])
            if "keep" in w and r not in w["keep"]: continue
            if "above" in w and max(high[p[0]] for p in f) < w["above"]: continue
            for k in range(1, len(f) - 1):
                tris.append([f[a][0] for a in (0, k, k + 1)]); uvs.append([f[a][1] for a in (0, k, k + 1)]); region.append(r)
        tris, uvs, region = np.array(tris), np.array(uvs), np.array(region, np.uint8)
        # Pictures repeat past the edge of the unit square; whole numbers fall away.
        flat = np.mod(t, 1) if (t.min() < -.01 or t.max() > 1.01) else np.clip(t, 0, 1)
        vertex, tex, idx = split(tris, uvs)
        pack = Pack()
        pack.head["fit"] = fit
        pack.add("refs", refs.astype(np.uint16)); quantised(pack, "bary", bary); quantised(pack, "off", off)
        pack.add("uv", np.round(flat[tex] * [1, -1] * 65535 + [0, 65535]).astype(np.uint16)); pack.add("vertex", vertex.astype(np.uint16)); pack.add("index", idx.astype(np.uint16)); pack.add("region", region)
        if "above" in w: hides = [(int(a), int(a)) for lo, hi in hides for a in range(lo, hi + 1) if mean[a, 1] > w["above"] + .05]
        pack.add("hides", np.array(hides if w.get("hides", True) else [], np.uint16).reshape(-1, 2))
        assert len(vertex) < 65536
        entry = {"kind": kind, "triangles": len(tris)}
        texts = {}
        if mat and (path.parent / mat).exists():
            m = (path.parent / mat).read_text(errors="replace")
            for key, what in (("diffuseTexture", "picture"), ("normalmapTexture", "relief")):
                q = re.search(rf"^{key}\s+(\S+)", m, re.M)
                if q and (path.parent / q[1]).is_file(): texts[what] = path.parent / q[1]
        texts |= {k: next(iter(sorted(PACKS.rglob(f))), None) for k, f in w.get("textures", {}).items()}
        cut = kind in ("hair", "brow", "lash", "beard")
        if texts.get("picture"):
            im = picture(texts["picture"], OUT / f"wear/{name}.webp", w.get("size", 1024), quality, keep_alpha=cut or w.get("alpha", False))
            entry["picture"] = f"wear/{name}"
            a = np.asarray(im.convert("RGBA")).astype(float) / 255
            s = a.shape[0]
            entry["dye"] = {}
            for r in sorted(set(region.tolist())):
                mask = Image.new("L", (s, s), 0); d = ImageDraw.Draw(mask)
                for q in flat[uvs[region == r]]: d.polygon([(p[0] * s, (1 - p[1]) * s) for p in q], fill=1)
                on = (np.asarray(mask) > 0) & (a[..., 3] > .5)
                entry["dye"][str(r)] = [round(float(x), 4) for x in srgb(a[on][:, :3]).mean(0)] if on.any() else [.5, .5, .5]
        if texts.get("relief") and not cut:
            picture(texts["relief"], OUT / f"wear/{name}_relief.webp", w.get("relief", 512), 82)
            entry["relief"] = f"wear/{name}_relief"
        index[name] = entry
        pack.save(OUT / f"wear/{name}.bin")
    with ThreadPoolExecutor(6) as pool: list(pool.map(one, [(n, w) for n, w in WEAR.items() if not JUST or n in JUST]))
    (OUT / "wear.json").write_text(json.dumps(dict(sorted(index.items())), indent=0), encoding="utf8")
    print(sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file()) / 1e6, "MB in all")


cloth = lambda src, kind="suit", **k: dict({"from": src, "kind": kind}, **k)


WEAR = {
    **{f"brow_{n}": cloth(f"eyebrow{n:03d}", "brow", size=256) for n in (1, 2, 3, 5, 10, 12)},
    "lashes": cloth("eyelashes01", "lash", size=256),
    "teeth": cloth("teeth_base", "mouth", size=256, pieces=0),
    "tongue": cloth("tongue01", "mouth", size=256),
    # Hair
    "crop": cloth("short01", "hair"), "bowl": cloth("short02", "hair"), "sweep": cloth("short03", "hair"), "slick": cloth("short04", "hair", size=512),
    "bob": cloth("bob01", "hair"), "long": cloth("long01", "hair"), "ponytail": cloth("ponytail01", "hair"), "afro": cloth("afro01", "hair", size=512),
    "quiff": cloth("culturalibre_hair_05", "hair", size=512), "shag": cloth("culturalibre_hair_06", "hair", size=512), "lob": cloth("toigo_curled_under_bob", "hair"), "fringe": cloth("cortu_straight_bangs", "hair", size=512),
    "beard": cloth("rehmanpolanski_beard_viking", "beard", size=512), "moustache": cloth("rehmanpolanski_moustache_viking", "beard", size=512), "goatee": cloth("culturalibre_faun_beard", "beard", size=256),
    "glasses": cloth("spamrakuen_tbm_glasses_frames_01", "glasses", size=64),
    # Tops, bottoms and whole outfits
    "shirt": cloth("male_casualsuit01", cut=1.42), "stripes": cloth("male_casualsuit03"), "field": cloth("male_casualsuit05"), "overalls": cloth("male_worksuit01"),
    "suit": cloth("toigo_male_suit_tie_and_jacket"), "dinner": cloth("toigo_suit_with_jacket_and_bowtie"), "double": cloth("toigo_male_double-breasted_suit"), "slim": cloth("toigo_male_suit_3"),
    "skirtsuit": cloth("toigo_female_suit"), "trousersuit": cloth("toigo_female_suit_2"), "blouse": cloth("female_elegantsuit01"),
    "sweater": cloth("toigo_fisherman_sweater"), "tee": cloth("toigo_basic_tucked_t-shirt", size=512), "polo": cloth("namuhekam_male_polo_shirt", size=512),
    "trousers": cloth("toigo_wool_pants", size=512), "cargo": cloth("cortu_cargo_pants"), "shorts": cloth("toigo_wool_pants", size=512, above=.58), "skirt": cloth("toigo_long_full_skirt", size=512),
    "robe": cloth("mindfront_kimono"), "dress": cloth("toigo_shift_dress", size=512),
    # Feet, hands and heads
    "brogues": cloth("shoes01", size=512, pieces=0), "lace-ups": cloth("shoes03", size=512, pieces=0), "derbies": cloth("shoes04", size=512, pieces=0), "trainers": cloth("shoes05", size=512, pieces=0),
    "boots": cloth("toigo_ankle_boots_male", size=512, pieces=0), "flats": cloth("toigo_ballet_flats", size=256, pieces=0),
    "fedora": cloth("fedora01", "hat", size=512), "bobble": cloth("joepal_xmas_cap", "hat", size=512, pieces=1), "cloche": cloth("aethelraed_unraed_cloche_hat", "hat", size=512, pieces=1), "gloves": cloth("toigo_gloves_short", size=256, pieces=0),
}

if __name__ == "__main__":
    if ONLY in (None, "shapes"): bake_shapes()
    if ONLY in (None, "skins"): bake_skins()
    if ONLY in (None, "wear"): bake_wear()
