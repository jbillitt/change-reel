---
name: writing-pr-descriptions
description: Use when writing or updating a GitHub pull request description for a code change in any repo, when asked for a change reel, video or UI recording of a PR, or when DMing someone on Slack to ask for a review, tick or approval of a PR.
metadata:
  version: "2.0.0"
  summary: "PR descriptions reviewers can read in five minutes: the design decision first, a gated, animated Mermaid diagram, short ASD-STE100 prose, review-request DMs and a narrated change reel, all made locally."
---

# Writing PR descriptions

A PR description is a reviewer's first five minutes. Show the change as a picture when the change has a shape, then explain it in short, plain sentences. Every mark on the diagram must mean something.

## 1. Gate: does this change earn a diagram?

Draw one when **any** of these is true:
- The change crosses a boundary between two or more services, apps, libs or modules.
- It changes a data flow, a call order, a state machine, or an API contract.
- It adds, removes or re-routes a dependency between parts.
- It changes UI internals: state, selectors, sagas, effects, API calls, routing. Many UI changes are not visual; treat these as data flow.
- It changes a package: a minor or major dependency bump, or a change to a shared lib that other apps consume.

These rules win. Write text only when **none** of them is true. A one-file change to an API contract, or a flag flip that changes a rollout state, still gets a diagram. Changes that usually match none of them: copy, formatting, renames, tests-only, docs-only, reverts, patch bumps with no API or behaviour change, and purely visual UI changes (offer a UI recording instead, section 6).

Build the diagram from the diff you already know. Do not read more files or spawn agents to draw it.

## 2. The diagram

Use current Mermaid syntax (every form below parses on 12.1.0). **Max 12 nodes.** Show only the parts the change touches, plus one neighbour each side for context. Pick the type that shows the change best:

| The change is about | Diagram |
|---|---|
| A data flow or a dependency between parts | `flowchart` (default) |
| Call order, retries, async hand-offs | `sequenceDiagram` |
| UI state, a lifecycle, a flag rollout, a saga | `stateDiagram-v2` |
| Service or infrastructure topology | `architecture-beta` |
| A package: what it changes for its consumers | see "Package changes" below |

Colour encodes, never decorates - one meaning per colour, always:

```mermaid
---
config:
  look: neo
---
flowchart LR
  accTitle: Resize and crop now call rust-resizer
  UI[media-ui] e0@--> BFF[media-bff]
  BFF e1@==>|resize, crop| API[rust-resizer]
  Q@{ shape: h-cyl, label: "audit queue" }
  API e2@--> Q
  BFF -.->|old path| OLD[node-resizer]
  e0@{ animation: fast }
  e1@{ animation: fast }
  e2@{ animation: slow }
  class API added
  class Q added
  class OLD removed
  classDef added fill:#1a7f37,stroke:#1a7f37,color:#fff
  classDef changed fill:#9a6700,stroke:#9a6700,color:#fff
  classDef removed fill:none,stroke:#8c959f,stroke-dasharray:4 3,color:#8c959f
```

- `added` green, `changed` amber, `removed` grey dashed. Unchanged nodes keep the default style. These fills read in GitHub light and dark mode. When every node is new (a new tool or skill), use no colour.
- **Colour says what changed. Motion shows one journey.** Pick the one request or event the PR is about (a resize, a Merge click) and animate every edge it travels after the change, from its entry point to its result, unchanged hops included. A moving line that starts or stops in the middle of a route reads as random. Give each edge an id (`eN@`) and `eN@{ animation: fast }`. Use `slow` only for the async or background part of the same journey (a queue, a job). Never animate a removed path, an edge the journey does not take, or more than one journey.
- When the journey branches, animate the branch the PR changes; animate both only when both are new behaviour.
- **Shapes carry type:** `cyl` database, `h-cyl` queue or stream, `doc` file or config, `cloud` external service, `stadium` user entry point. Plain rectangles for code.
- **Look:** start every diagram with the `look: neo` frontmatter. Use `handDrawn` only for a rough proposal or a spike PR.
- In a `sequenceDiagram`, wrap the new steps in `rect rgba(26,127,55,0.15)` ... `end`. It has no classes or animation.
- `architecture-beta` has no classes or animation. Mark new or removed parts in their labels ("audit queue (new)"), and use it only when the topology itself is the point.
- Label edges sparingly: a verb or a payload, 1-3 words.
- `accTitle:` is the alt text. Write it as the one-line "what changes".
- When the change re-routes a flow, a before/after pair is clearer than one busy picture: show "After" open, put "Before" in `<details>`.
- Syntax safety: quote any label with `()`, `:` or `/` as `A["label (x)"]`; never use `end` as a node id; one statement per line; declare a shaped node (`X@{ shape: ... }`) on its own line before its edges; apply classes to shaped nodes with `class X name`, not `:::`.

Below the diagram, write one legend line whenever colour or motion is used, and name the journey in it: `Moving line: the path a resize takes now (slow part: async). Green = new. Grey dashed = the old path.`

### Package changes

Show what the package changes for the code that uses it, not the package's insides. Pick one:
- **Blast radius:** a `flowchart` with the package in the centre and its consumers around it. Colour each consumer by impact: `changed` for code you had to edit, default for no change needed.
- **API delta:** a `classDiagram` with a `Before` and an `After` class for the export that changed, side by side. Style `After` as `changed`; Mermaid cannot style single members.
- **Behaviour delta:** a before/after `flowchart` of the one behaviour that changed (for example, a retry, a default or a render path).

If no form fits, invent one that shows the consumer's view. Keep the 12-node cap.

### Unsupported on GitHub

GitHub sets its own Mermaid version. If a live PR shows a Mermaid error, remove the feature that caused it from that PR, then add it to this list so later diagrams do not use it:

- (none found: every form in this skill rendered on GitHub on 2026-10-07)

## 3. The text: about 80% ASD-STE100

Fill the repo's PR template if it has one, with the Design part and the diagram after the summary. Otherwise use this shape:

1. **Summary** - one sentence, max 20 words: what changes and why.
2. **Design** (when a choice was made; see below).
3. **Diagram** (if the gate passed).
4. **Why** - 1-3 sentences. Include the one number that matters, if there is one ("3 calls become 1").
5. **Changes** - max 6 bullets, one line each, grouped by area.
6. **Testing** - what you ran and what you saw. If you ran nothing, say so. A UI recording and a design receipt go here (section 6).
7. **Risk and rollback** - 1-2 lines. Put them in a `> [!WARNING]` box only when the change is live on deploy with no flag, or has a data migration or contract change. Otherwise use a plain line.
8. **Start here** - the one file a reviewer should read first.

### The Design part

CI checks the code. A reviewer's real job is the choices: is this the right approach, and is it built as designed? The Design part puts those choices first. Write it for every PR that earns a diagram and every visible UI change. Leave it out of mechanical PRs: bumps, renames, reverts, copy and formatting.

```markdown
### Design
**Decision:** The saga calls rust-resizer for a resize, through a new port, behind a flag for resize only.
**Not chosen:**
- Route the resize through the BFF to rust-resizer: that keeps the BFF coupling this work removes.
- One flag for resize and crop: we could not turn resize off without turning crop off too.

**You are judging:** whether the client can build `{ id, status }` itself from rust-resizer's empty reply, instead of fetching the image again.
```

- **Decision:** one or two sentences. Say what you chose in the reader's words, not the code's.
- **Not chosen:** one line for each option you really considered, with the reason you rejected it. Max 3. Do not invent weak options to reject. If you considered no other option, write only the decision.
- **You are judging:** the one or two questions only a person can answer: a trade-off, a risk you accepted, a name, or how the UI feels. Never a thing that CI or the tests already check.

When a visible UI change has a Figma design, also add a design receipt (section 6).

STE rules to apply:
- One idea per sentence. Max 20 words for steps, 25 for descriptions.
- Active voice. Present, past or simple future tense.
- One word, one meaning: "use" not "utilise", "start" not "initiate", "do" not "perform", "make sure" not "ensure".
- Keep articles ("the", "a"). Do not stack more than three nouns.
- Max 6 sentences per paragraph. Use lists for sequences.
- The 20% allowance: code identifiers, standard software terms (roll back, merge, flag), and an "-ing" form where the rewrite reads worse.

## 4. Slack DM for a tick or approval

Run `gh pr view <n> --json url,title` for the link. Write the DM at about 50% STE: lead with the ask, then what changes, then anything the reader must know. Max about 60 words. No diagram or text sketch: the PR link carries the diagram.

```
Hi, can you give this a tick? [the PR](url)
It moves resize and crop to rust-resizer, behind a flag.
Flag is off in prod. No user change until we turn it on.
```

Keep the details that change the reader's decision (flag state, risk, deadline). Cut background, thanks paragraphs and restated PR text.

## 5. Change reel (video)

A reel is a short narrated video, with music, that explains what changed and why as motion design: kinetic type, the mechanism running, the real hunk, the reviewer's check. It does not replay the diagram. Write the script, shots and artwork as data. Node voices the script and times every shot to the voice. A Rust binary draws the 1920x1080 film at 30 fps: wgpu for lit 3D, tiny-skia for vectors, with bounded frame workers. FFmpeg mixes and encodes it. No browser and no hosted renderer: everything runs on this machine. Never run `hyperframes publish`, `cloud`, `lambda`, `cloudrun`, `auth`, `usage`, `catalog`, `add`, `skills` or `preview`, and never send PR content to a hosted voice, music or video service.

**When:** the diagram gate passed and the change is medium or complex (three or more parts touched, a re-route, or a state or contract change). Also make one whenever someone asks for a reel. A simple diagram change gets no reel.

**Who writes it:** keep the script, storyboard and frames together. Whatever model is writing, use the character checks below for every cast scene. A model choice does not replace looking at the result.

**Set-up** (once per machine), from this skill's folder:

```bash
node reel/setup.mjs --check   # JSON: status ok | needs_action, with actions
node reel/setup.mjs           # installs what is missing, all local, including the Phonon voices
node reel/setup.mjs --natural-voices   # optional: Chatterbox-Turbo voices, about 3.5 GB more
```

Install stable Rust and a C linker first: Visual Studio's C++ tools on Windows (with the `stable-x86_64-pc-windows-msvc` toolchain), Xcode's command line tools or `build-essential` elsewhere. Set-up builds the locked `reel/native` binary with Cargo. Run it again after a change to the Rust or the shaders.

Set-up also clones HyperFrames' own skills and block registry (Apache-2.0, about 106 MB) to `~/.cache/pr-reel/hyperframes-src`, called `$HF` below, at the tag of the installed CLI. They are design references and sound effects, not the renderer. The craft documents are vendored in this skill at `references/hyperframes/`, called `$REF` below (Apache-2.0, unmodified from v0.8.138, see its `NOTICE.md`), because later HyperFrames releases delete most of them.

Set-up also fetches the music's recorded instruments: the GeneralUser GS SoundFont (32 MB, free for private and commercial music; its licence is saved beside it in `~/.cache/pr-reel/soundfont`) from its author's GitHub repository at a pinned commit, checked against a pinned SHA-256, and `tinysoundfont` (MIT) to play it. If either cannot be installed, the check reports `music: synthesised` and reels still build.

Builds use Phonon 31M (`gradium/phonon-31m-en`, Apache-2.0) when it is set up, otherwise Chatterbox-Turbo (MIT). `REEL_TTS=phonon`, `chatterbox` or `http` picks one. Phonon maps each voice name to one of its own catalogue voices (`af_*` and `am_*` to American, `bf_*` and `bm_*` to British) and takes a few seconds a line on CPU. `REEL_PHONON_VOICES` (JSON, our voice name to a Phonon catalogue name or a `.safetensors` voice file) overrides the map on one machine; use only a voice you have the rights to. Chatterbox clones its timbre from a synthetic clip per voice name, made once by Phonon's catalogue voice (never a `REEL_PHONON_VOICES` override), so no real person is cloned (about 30 s a line). Without Phonon set up, Chatterbox can only use clips it already has. Both engines use at most half the cores (six at most), and run offline after set-up. These engines read spelling, not phonemes, so the build spells acronyms as letters ("A P I"), lowercases shouted words ("RESIZED") and splits `userId` and `rust-resizer`. A local Whisper checks every take against the script, re-takes misheard lines, and records when each word is spoken; frames reveal on those timings. `reel: check pronunciation` means three takes still missed. For every engine, the build also respells words that are spelt one way and said two ways, from the sentence: "it was read" and "the saga read" say *red*, "to read", "please read" and "read-only" say *reed*. For a word it still gets wrong, give the line a `speak` (what the voice says) beside its `say` (the caption); `speak` is voiced exactly as written. With `http`, word timings are estimated from word length.

`REEL_TTS=http` uses a speech server on this machine with an OpenAI-style `POST /v1/audio/speech` (default `http://127.0.0.1:3900/v1/audio/speech`). Set `REEL_TTS_URL`, `REEL_TTS_MODEL` and `REEL_TTS_VOICES` (JSON, our voice name to the server's) as needed. The build refuses any host that is not loopback. Pick a model with MIT, Apache-2.0 or CC-BY-4.0 weights.

If `status` is not `ok`, show the `actions` and stop. Uploading video needs `gh` 2.99.0 or later (`--attach`); the check probes the flag and prints the upgrade command for the OS.

**Read the HyperFrames references before you write.** They are the motion-design craft the reel is built on. Read them; do not run their workflows.

| Read | For |
|---|---|
| `$REF/skills/pr-to-video/references/story-design.md` | The archetype (changelog, feature reveal, fix explainer, refactor walkthrough), the hook and the beats |
| `$REF/skills/pr-to-video/references/motion-language.md` | The move vocabulary and the motion doctrine. Load-bearing |
| `$REF/skills/pr-to-video/references/visual-design.md` and `cut-catalog.md` | Shot sequences, layout, and cuts inside a frame |
| `$REF/skills/pr-to-video/references/code-vocabulary.md` | Which `code-*` block shows which code beat, and how to show behaviour |
| `$REF/skills/hyperframes-animation/blueprints-index.md`, then `blueprints/<id>.md` and `rules/<id>.md` | The shot shape and the recipe for each move you use |
| `$REF/skills/hyperframes-animation/transitions/catalog.md` | What each transition means |
| `$HF/registry/blocks/*/registry-item.json` | 173 blocks, for visual ideas only: the build does not run their code. Search them with Grep, not `hyperframes catalog` (that is hosted) |
| `reel/PITFALLS.md` | Mistakes that real reels made. Read it before the first frame |

These skills are written for HyperFrames' own pipeline. Borrow their taste and rules, not their steps: skip the intent interview, `BRIEF.md`, HeyGen voices and music, media-use, avatar downloads, frame workers and their CLI commands. This build owns audio, timing, assembly and render.

**Write `reel.json` and the frames** beside the PR body. `reel/examples/plays/reel.json` is the reference reel (a post room in the paper look): plays for the story, then the code panel, a play for the consequence and the checklist panel. Copy its shape, never its world or story.

1. **Story.** Pick the archetype from `story-design.md`. Size the reel from the diff (`gh pr view <n> --json additions,deletions,changedFiles`): up to about 50 changed lines, 20-30 s; up to about 200, 30-45 s; more, 45-60 s. Never more than 60 s. Voices run at about 2.4 words a second. The tier is a ceiling: a one-idea change gets a short reel.
2. **Storyboard.** Before any drawing, list the scenes: the beat, the blueprint id, the moves (with rule ids), which element reveals on which spoken word, and the transition in. Keep it in your reply or a scratch file; it is not committed.
3. **World, telling, look, set and director's brief: deal them, every reel.** Name the change pattern from the diff (`reroute`, `gate`, `validate`, `translate`, `cache`, `retry`, `queue`, `migrate` and others), then run `node reel/pick-scenario.mjs --pattern <pattern> --seed "$PR" --size <small|medium|large> --summary "<PR title>"` (add `--tags auth,billing` when helpful, `--humour` for a humour reel, and a second pattern as `--pattern queue,ratelimit` when the diff shows two). It deals three deliberately contrasting pitches: **Mechanical Precision**, **High-Concept Cinema** and **Wildcard**, from 91 worlds, 12 tellings (or 69 staged humour frames with creative briefs), 12 looks, 22 sets, 10 cast archetypes (from nobody on screen to two crews of three), 12 physical event mechanics, 10 camera compositions, 16 storyboards and 16 twists, while avoiding recent picks on this machine. Each pitch is built outwards from its event, so its parts agree: the cast has enough performers for the event, the composition can shoot it, and the mood suits the composition and the look. The local time of the run leans every pitch's mood (the wildcard hardest) and is given as `ambient_cue`. The deal also carries an `invent` brief: a register (miniature, after hours, inspection day and others, turning over with the date) for one world of your own, taken from the nouns of the diff. Pitch that world beside the three dealt, then pick the one whose mapping is exact for this diff. Each pitch also carries `play.music`, a score cue: a style that suits the pattern (the wildcard reaches outside it), an emotional arc from the event, an arrangement from the composition, an ending from the twist and a colour voice. Record the pick by id as `"scenario": { "world": "...", "telling": "...", "set": "...", "genre": "...", "cast": "...", "event": "...", "composition": "...", "twist": "..." }` (leave out what does not apply), set `look` and copy `play.music` without its `brief` to `music` in `reel.json`; the build logs them so the next deal moves on. A test or timing render sets `REEL_NO_HISTORY=1` so it stays out of that log.
   - **Commit to the director's brief.** Don't default every reel to one human walking across an office. Honour the dealt `play.cast_archetype` (solo physical performer, odd-couple duo, 3-4 person ensemble in `arc`/`chevron`/`tiers`, lead vs. exponential crowd, or deadpan non-human `gnu`/`duck`/`robot`/`critter` cast), the dealt `play.event` (e.g. `lights` blackout reveal, exponential pile-up, uncut regroup, foreground wipe, silent mishap + comic pause), and the dealt `play.composition` (`locked-tableau`, `overhead-geometry`, `handheld-doc`, `noir-chiaroscuro`, `ots-duel`, `miniature-diorama`, `tracking-procession`, `dolly-twist`), or explicitly choose a stronger one for the diff before writing `reel.json`. The dealt `play.twist` is the one bold choice of the reel (open on the consequence, one continuous take, end on the case still refused): keep it visible in the finished cut.
   - **Draw the world, not the system.** The PR body already has the diagram. A reel's plays stage the world (the letter, the sticker, the sorting desk), with its parts labelled by the real component names in `tag` titles so the mapping stays exact. A boxes-and-arrows diagram of services is not a world. The code panel and the checklist panel are the only beats that leave the world.
   - **Look:** every play is drawn in the reel's `look`: the renderer adds its lines, flat bands, ink palette and print (paper grain, halftone, scanlines, tilt-shift), and the panels take its colours. Follow the candidate's `look_brief` when you dress the set and choose the light. One play can take another look with `play.style`.
   - **Set:** stage the plays on the dealt `play.set` and `play.mood`, or the set in `native-sets.mjs` that stages this world better. `play.learn_from` names the example film whose grammar suits the pattern. A humour candidate's frame brings its own set and optional `genre_brief`; the play carries the humour, so leave the humour overlay out and set `"coldOpen": false`.
   - Compare the candidate's `play.storyboard` with a different way to show the mechanism. Change the viewpoint or the physical rules, not just the set. A queue could be a single unbroken tracking shot past waiting callers, or a parcel's-eye view that cuts overhead as one line splits into lanes. Pick the version that explains the real constraint with the sound off.
   - Give the sequence a visual question and a payoff. Establish a recognisable arrangement, change it on a specific word, then return to the opening composition with one telling difference. Or match-cut on a moving prop, let an obstruction clear to reveal the consequence, or hold on a listener who spots the exception first. Vary the grammar across reels.
   - Sketch foreground, action and background for the important shots. Record who starts where, where they end up, the eyeline, what stays fixed across the cut and where captions fit. Leave a beat for the audience to read the changed state. A locked frame often sells ambitious choreography better than a moving camera.
4. **Scenes.** Every story beat is a `frame` with `"world": { "play": ... }` (see "Cinematic plays" below). The code beat is `"native": "code"` with a `code-diff` (or other code) block; the reviewer's check is `"native": "check"` with `checks`, 1-3 cards of `{ "word", "name", "detail" }`, each dropping on its spoken `word`. Cut from a play into a panel and back with `push`. Most beats carry two or three reveals per spoken line. Put real effort into the staging: props that mean something, light, lenses, titles.
5. **Close** on the reviewer's check as the last spoken line, then a built-in `card`.

**Native frames.** Put a unique lowercase `id` on each `type: "frame"`. Use `voice` with `lines` or a positive `hold` without speech. Keep the subject in the middle 80% and leave the bottom 165 px for timed captions. HTML frames from version 1 are rejected: redraw them as native layers, or stay on 1.3.0 for that reel.

**Shot direction.** Keep the chosen look, narration and story principles. Design new shots around what changes rather than tracing the old layouts. Establish the world, cut in to the cause, follow the consequence, then give the reviewer a clean hold. `director` on the reel or scene overrides the look's default: `editorial` protects dense diagrams, `workshop` tracks objects, `cinema` permits tighter inserts. For vector art override with `shots`, e.g. `[{"at":0,"zoom":1},{"line":1,"x":630,"y":465,"zoom":1.6,"cut":true,"sync":"bass"},{"at":8,"zoom":1,"duration":1.4}]`. Positions anchor the zoom; use `line` for a spoken line or `at` in visual seconds. Keep keys increasing. Captions and chapter marks stay locked to the screen. For 3D, direct the camera itself and use `sync` on a camera key to move its landing to a nearby beat or part.

**New artwork.** Compose your own `layers` in painter order, in 1920x1080 pixels. Times are seconds from the start of the visual including its incoming half-transition. An optional `start`, `end`, `duration` and `from`/`to` animate [x offset, y offset, scale, opacity]. Colours are #rrggbb or #rrggbbaa. The bundled faces (Archivo, JetBrains Mono, Caveat) cover Latin letters and arrows; a snapshot names any character they lack. Example:

```json
{"type":"frame","id":"route","hold":3,"layers":[
  {"type":"line","args":[360,490,1500,490,9,"#5586aa"]},
  {"type":"circle","args":[360,490,35,"#f6b451"],"from":[0,0,1,1],"to":[1140,0,1,1],"duration":1.4},
  {"type":"text","args":["Delivered",1500,550,46,"#fafafa",{"align":"center","weight":"bold"}],"start":1.2,"from":[0,16,1,0],"to":[0,0,1,1]}
]}
```

Also use `rect` [x,y,width,height,colour,radius] and `poly` [points,colour]. Layer `start`/`end` and shot, camera or object `at` accept a speech cue instead of seconds: `{"line":1,"word":"resize","offset":-0.12}`. Lines and numeric words are zero-based. `end:true` uses the word or line end. For detailed illustration see `native-frames.mjs`: group related shapes, choreograph the handoff between objects, reveal on absolute `line.words[].start`, never advance state by counting frames. Use real labels and code, not the example story. Text options include `align`, `weight`, `mono`, `hand`, `maxWidth`. Text anchors at the top.

**Lit 3D worlds.** Give a frame a `world` with `objects`, `camera`, `samples` (1, 2, 4 or 8) and optional `aperture`. See `native-world.mjs` for the bell table, hand-painted instrument dial, physical swings, level matching, focus changes and projected callouts. Use the same principles on a different world:

- Objects use `shape` (box, cylinder, sphere, torus, lathe with radius-height profile, or nonindexed mesh with flat xyz positions and normals), `color`, `material` (metal, lacquer, enamel, glass, matte, wood, paper), `position`, `rotation` (radians), `scale` and optional animated `keys` with increasing `at`. Y is up. Size props to the job. Space objects by their actual extent, not just cue times. Check shadows and intersections at both endpoints and while moving.
- Start the camera at `{"at":0,"target":[0,0,0],"distance":10}`. Each subsequent key needs a later `at`, `target`, and `distance`. Optional `radius` fits a subject sphere above captions; `yaw`, `pitch`, `roll` are radians. Use 28-35 degrees vertical `fov`. `focus` offsets the focus plane in world units. Use a motivated `move` (dolly, track, orbit to reveal depth, hold with identical poses) or omit for seeded variation. `cut:true` jumps without smearing across a cut. Use 4 samples and aperture 0.035 for the finished image. Keep type outside the shutter.
- Match a landing to a bar or accent with `syncCue(clock, time)` in a native world, or name a part (keys, bass, drums, lead) as the third argument. This moves visual cues at most 120 ms, never speech or captions. Silent frames keep the authored timings. No idle motion.

**Cinematic plays.** Every story scene is a play: give the frame `"world": { "play": {...} }`, a set, a cast that acts, and a shot list shot through real lenses. Study `reel/examples/films/dispatch.json` for a low queue-level view, a reaction, an overhead transformation and a three-person reveal. `mockumentary.json` is the dialogue reference. The other genre shorts offer different ways to tell the story. Keep screen direction consistent across a cut.

**Character checks, before writing a shot and again before delivery:**

1. **Cast the rig, not the parts.** Use `world.play.cast` for the built-in anatomy, joint bends, skin, eyes and contact motion. Keep the same ID and performer. Give each actor a target and one reason to move. Don't invent shader, IK, viseme or brow fields, or rebuild a face with raw spheres.
2. **Time the performance.** Give the speaker a `voice` and put its ID in `lines[].who`; omit `who` for narration. The rig handles lip shapes, blinks and breath. Don't loop `talk` or key brows to syllables. Cue one reaction to a change of meaning. For “The fourth still waits”, peak on “fourth” and settle by the line end: `{"who":"porter","do":"sceptical","at":{"line":0,"word":"fourth","offset":-0.2},"until":{"line":0,"end":true}}`. Line and word indices start at zero.
3. **Show travel and contact.** For a walk, start at `[-1.5,0]` and use e.g. `{"who":"lead","do":"walk","at":0,"to":[1.5,0],"for":2.3}`. Use a fixed full view of the route or a visible landmark. End travel before a pickup; use `until` instead of `for` to land on a word. To look up from a standstill use `{"who":"lead","do":"look","at":2.5,"target":[5,4,0]}`. Keep a prop out of the gesturing hand. Stagger crossings or move marks, not just the camera.
4. **Inspect real frames.** Set `"rehearse":true`. Check the start, midpoint and landing, plus the peak reaction and a silent gap in the voiced take. Look for a planted foot or paw against the floor, lips closed in pauses, still listener mouths, sleeves clear of desks and hands clear of faces. For a `gnu` or `critter`, show a side-on crossing then a three-quarter close-up; inspect open and closed lids, muzzle, ears and horn tips inside the letterbox. Fix the route, cue or framing and recheck. If rendering is unavailable, report what remains unverified.
5. **Keep the laptop budget.** Use automatic detail and adaptive sampling; reserve `hero` for a lead that needs it, `extra` for distant crowds. Don't stack full renders. For engine changes compare alternating runs of the same shot, audio and resolution; investigate a median render increase above 10% before accepting it. Count speech generation separately.

**Play fields:**
- `set`: `stage`, `office`, `desert`, `savanna`, `street`, `space`, `vault`, `castle`, `courtroom`, `city`, `meadow`, `interrogation`, `ruin` (a run-down house), `bigtop`, `fairground`, `rooftop`, `shop`, `forecourt`, `bathroom`, `photo`, `catwalk` or `outpost` (or `{ "kind": ..., options }`). Each brings a `mood` (`studio`, `golden`, `noon`, `night`, `noir`, `space`, `office`, `dusk`, `torch`, `interior`, `heist`, `storm`, `bigtop`); override with `mood`, `sun: [azimuth, elevation]` or `light` fields. `aspect` defaults to 2.39 (letterboxed), 16:9 for the office. Every play shades creases and contact points (ambient occlusion), so props sit on the floor and stacked items separate; `"occlusion": 0` on the play turns it off and a value up to 2 strengthens it.
- `cast`: `{ id, kind, at: [x, z], face (degrees, 0 faces the default camera), voice }`. Kinds: person, robot, blob, critter, alien, knight, wizard, cowboy, detective, astronaut, judge, chef, worker, royal, gnu, duck. Keep the same actor ID across scenes. The reel `seed` (otherwise PR or title) and ID pick a consistent look. Override `portrait` (`angular`, `heart`, `square`, `oval`, `broad`, `tapered`), `outfit`, `skin`, `hair`, `hairStyle` (`short`, `crop`, `long`, `bun`, `curly`, `ponytail`, `wig`, `bald`), `eyeColour`, `beard`, `hat`, `hold` (including `toothbrush`, `nozzle`, `card`), `tie`, `build`. A line with `"who"` is spoken by that actor in their voice, and their mouth moves on its words. `"pause"` on a line adds seconds of silence first: comic timing lives there.
- For a recognisable silhouette, start with `{"id":"host","performer":"vale"}` (blazer and glasses), `moss` (pullover and scarf), `kit` (field jacket and satchel) or `pip` (shirt, braces and tie). These are optional templates, not IDs. Keep the template consistent across scenes. Override `costume` (`blazer`, `pullover`, `field`, `shirt`) independently of `outfit` (colour). Set `glasses`, `scarf`, `satchel` or `braces` to `false` to remove them. Use `think`, `type`, `shrug` or `talk` to give the arms a purpose.
- For ensembles, use `"blocking":"auto"` on the play. Omit `at` for automatic placement or use `mark` (`left`, `right`, `centre`; office adds `presenter`, `colleague`, `aisle`; courtroom adds `counsel`, `witness`, `floor`; interrogation adds `observer`). Define extra `marks` as `{"door":[2,-1]}` and `obstacles` as `[[x,z,halfWidth,halfDepth]]`. Unlocked static shots try several angles; specify `side` to lock one. Use `"rehearse":true` for warnings alone. Rehearsal also checks each cut against the shot before it: it warns when a cut crosses the line between two actors (mirror the sign of `side` on the reverse angle), when three or more actors are in both shots and two of them swap left and right, when a cut repeats a framing (a jump cut), when a speaking face sits under the captions, and when the camera is inside an actor or a set obstacle (a black or torn frame). An unlocked shot auditions onto the previous shot's side of the line. Check flagged times in snapshots: these are sampled face and footprint estimates, not limb or prop collisions.
- Stage an exchange in three-quarter views with a listening reaction (`{"at":1,"who":"ana","do":"sceptical"}` or `"startled"`), not a row facing the lens. Set `"eyelines":true` on the play to turn each listener's head and eyes to whoever is speaking, a beat after the line starts; an authored `look` that is still held wins. Human detail follows the largest projected face in the play. Use `detail:"hero"` for a fast pass near camera, `"extra"` for distant walkers and the `crowd` prop for seated background rows. Check hats, hair and hands in profile as well as from the front.
- `props`: any of `native-cast.mjs` PROPS. Give actors and props a `mark` or `at` (`[x,z]` or `[x,y,z]`). Ensembles with unplaced individuals automatically block; `"blocking":"manual"` keeps the original origin fallback. Use `count` and `layout` (`pile`, `grid`, `line`, `column`, `ring`, `herd`, `scatter`, `arc`, `chevron`, `tiers`) for groups; `appear: { at, until, curve: "exponential" }` makes them arrive.
- Stage a hearing around an `arc` (`spread` radius, `sweep` degrees), put a lead at the tip of a `chevron` (`spread` sideways spacing, `depth` setback per step), or stagger `tiers` (`cols`, `depth`, `rise`). `yaw` rotates the arrangement in degrees; `face` controls actor orientation. To regroup without a cut use `{"at":{"line":1,"word":"three"},"who":["chief","porter","clerk"],"do":"walk","to":{"layout":"chevron","mark":"centre","spread":1.3,"depth":0.35},"for":1.5,"face":0}`. A group ID expands in order. A single mover can use `"to":"left"`. Inspect the midpoint as well as the destination: these are direct paths, not collision avoidance.
- Keep ordinary shots sharp. Use `focus`, `rack` or an explicit `aperture` only for an intentional focus effect. `aperture:0` removes lens offsets without turning off motion sampling. Plays default to four samples, dropping to two on quiet frames; use `"adaptive":false` to force the full count for comparison.
- `action`: `{ at, who, do }`. Moves (`walk`, `run`, `sneak`, `waddle`, `hop`, `fly`, `move` with `to` or `by`), looks (`look`, `glance` at the camera, `double-take`, `turn`), gestures (`wave`, `point`, `shrug`, `nod`, `shake-head`, `slump`, `facepalm`, `think`, `cheer`, `panic`, `tremble`, `bow`, `type`, `carry`, `sleep`, `salute`, `sigh`, `recoil`, `jump`, `finger-guns`, `brush`, `pump`), and states (`pop`, `vanish`, `drop`, `rise`, `launch`, `fall`, `get-up`, `sit`, `open`, `close`, `glow`, `ignite`, `spin`, `flatten`). `who` may name a crowd, with `stagger`. `who: "lights"` with `set`, `flash` or `dim` animates the light. `carry` with a `target` prop lifts it into the actor's hands until `until`; never fake a pick-up with `vanish`.
- `shots`: `{ at, on, size, lens, angle, side, move, place, hand }`. Sizes run `extreme-wide` to `extreme-close`; `lens` is millimetres on a full-frame gate; `angle` is eye, low, worm, high, top or dutch; `side` is degrees around the subject; `move` is push, pull, orbit, pan, track, crane-up, reveal, dolly-zoom, snap-zoom, drift, rise or whip; `place: left|right` puts the subject on a third; `ots`/`pov` name an actor; `hand` adds an operator's shake (a mockumentary wants 0.5). `kicker: true` (or a strength) aims the rim light from behind the subject for that camera angle, on the side away from the key: use it on a medium or closer shot when the subject merges with a dark set. Each shot is a cut unless `"cut": false`.
- `titles`: `title`, `chapter`, `lower-third`, `location` (typed), `statement` (big terse lines, `accent` words), `stamp`, `tag` (anchored to an actor or prop: label parts with real component names), `count`, `slide` (a deliberately dull corporate slide to break out of) and `end`.
- Humour is deadpan: true facts, said straight, with the absurdity in the picture, the escalation and the pause before the reaction. Never quote or copy a real film or show.

**Optional renderer benchmark (not a reel build step).** From `reel`, run `cargo build --release --locked --manifest-path native/Cargo.toml` once with a permitted Cargo source, then `node compare-motion.mjs <output-directory>`. The Rust binary uses wgpu for offscreen rendering, pollster for startup, serde/serde_json for shot data and bytemuck for GPU uploads. The comparison writes `desk.json`, `three.mp4` and `native.mp4`, and fails if any raw frame scores below 0.99 SSIM. Allow 350 MB temporary disk space. Times include process startup and pixel transfer (including browser serialization), not FFmpeg. This tests two camera shots on the same vertex-lit geometry, not full material, caption, audio or timeline support. Use `build-reel.mjs` for the finished film.

**Blocks.** Use native `code-diff`, `code-morph`, `code-highlight`, `code-scroll`, `code-typing`, `code-3d-extrude`, `code-particle-assemble` or `code-shader-dissolve` in a frame’s `blocks`. Give `states` (real before/after code), `lang`, `file`, optional `box` [x,y,width] in pixels and `at`/`until` as [line index,fraction]. Use the reference registry for visual ideas only. Rebuild other designs as native artwork.

**Transitions.** A scene's `transition` is how it arrives: `cut` (default), `push`, `push-up`, `wipe`, `iris`, `blinds`, `blur`, `zoom`, `light-leak`, `dip` or `glitch`, with an optional `transitionLen` (0.2-1.5 s, default 0.6). Choose by meaning: `push` for the next step, `wipe` for a reveal, `iris` for focus, `blur` or `zoom` for a change of level, `dip` for a chapter break, `glitch` for a failure. Use two or three kinds in a reel, not one everywhere and not a different one each time.

**Principles behind every reel.** These people inform how a reel explains, not how it looks. Never imitate their drawings:
- **Ramón y Cajal:** draw what you actually observed in the diff, and always show which way things flow.
- **Grant Sanderson:** build intuition before formality; let one representation transform into the next; keep one colour per idea for the whole reel.
- **David McCandless:** colour and size must encode something true; make the data beautiful by making it clear.
- **Richard Feynman:** the simplest true explanation, with one everyday analogy.
- **John Hattie:** say what the viewer will understand, and end with what success looks like (the reviewer's check).
- **Andrej Karpathy:** show the real thing (the actual call, the real hunk), built up step by step.
- **Henry Reich:** draw while you explain; reveal each piece as the voice reaches it.
- **Leonardo:** curiosity and cutaways; show the inside of the machine, annotated.

**Top-level fields:** `title`, `pr` (optional: a chip naming the repo and PR), `music` (see below), `coldOpen` (default `true`: the built-in hook card that shows `hook`, 3-7 words of outcome language; set `false` when the first frame is the cold open), `chapters` (`false` hides the progress ticks), `look` (the built-in scenes' style and the caption colours; `gnome95` by name only), `seed` and `tone`.

**Music.** Use a procedural bed: `"music": { "style": "pop" }`. `music_procedural.py` writes a short song from code in a few seconds, to the reel's exact length; there is no model. Pick the style for the story:

| Style | Sounds like | Good for |
|---|---|---|
| `pop` | Four-chord pop, synth or piano hook, claps in the chorus | A user-facing feature, a launch |
| `funk` | Slap or disco bass, clavinet chops, horn stabs | A satisfying fix, a clean-up that pays off |
| `arcade` | A game theme: bright lead, arpeggios, driving drums | A performance win, a game-like demo, a humour reel |
| `jazz` | Soft corporate jazz | A calm feature or walkthrough |
| `lofi` | Slow, dusty beats | A small fix or refactor |
| `garage` | Soft future garage | A big re-route |
| `rocksteady` | One-drop drums, melodic bass, guitar skank | A relaxed tidy-up, a dependency bump |
| `rumba` | Congolese rumba: one sweet lead guitar over light picking, clave and congas | A cheerful user-facing win |
| `deephouse` | Vocal deep house: off-beat bass, a kalimba or saw pluck figure, a wordless singer, a break and a drop | A steady pipeline or infrastructure change |
| `techno` | A hard kick over a rumble, acid line or dub stabs | Automation, CI, a background job |
| `powermetal` | Double kick, power chords, twin-guitar lead | A big migration |
| `fighter` | An arcade fight: galloping kick, riff, square-wave arpeggios | A showdown between two paths, a long-running bug beaten |

Each piece has verses, a hook, a break that leaves the hook out, and a last hook with every part playing. The hook is the best of 1,500 drafts, scored for a singable range, few leaps, notes that fit the chords, and what makes it stick: one high point on a strong beat, one leap that marks the motif, and a last note on the key note. It comes back note for note, and a bell-like voice teases its first bar before the first chorus. The tempo bends a little so the last hook ends as the reel does. The seed (default: the `pr` value, or the title) picks the key, tempo, chords, form, groove, lead instruments and hook, so every PR gets its own piece. If a tune does not suit, change `seed` and listen again. Cuts land in time: a scene cut gets a cymbal on the nearest beat when one falls inside the cut's sync window, otherwise a soft swell rises into it. Optional `bpm` (60-180).

The piece is played on recorded instruments from the GeneralUser GS SoundFont that set-up fetches; the parts that are synthesisers by nature (subs, pads, vocal chops, the acid line) stay synthesised. Without the SoundFont, or with `"synth": true`, everything is synthesised; the notes are the same either way. A MusicGen prompt string still works, but it takes minutes, sounds generic and loops after 30 s.

**Music follows the story.** The build tells the music what each scene is and when someone speaks. Energy comes from the kind of scene (a play, the code panel, the checklist, the card), its place in the reel (rising to a peak about 70% in) and its events (a blackout drops it, a crowd arriving lifts it). The energy picks the song form (the hook lands where the story peaks, a break where it rests, and the first hook by the second section), thins the drums in quiet scenes, and darkens or opens the tone. While a line is spoken, the answer phrases drop out and the bed dips in the voice's band, so the words sit in the rests. Colour parts play on instruments from the style's own palette: a counter-melody under the hook, a pad, a low ostinato for tension, brass stabs at a peak. The piece ends itself on the last downbeat instead of fading. Shape it with these optional fields:

- `emotion`: `calm`, `warm`, `curious`, `playful`, `tense` or `triumphant`, or a list of up to three for the opening, middle and close: `["curious", "tense", "triumphant"]`. Emotion picks the colour instruments: harp and slow strings when calm, pizzicato and tremolo when tense, horn and brass when triumphant.
- `arrangement`: when the colour parts play. `through` (from the first verse), `refrain` (in the hooks), `build` (one more layer each section) or `breath` (out for the section before the last hook).
- `colour`: the voice for the counter-melody and teaser: `glock`, `celesta`, `musicbox`, `bells`, `marimba`, `harp`, `pizz`, `strings`, `slowstrings`, `tremolo`, `brass`, `horn`, `mutetrumpet`, `choir`, `flute`, `warmpad` or `organ`. A style refuses what does not belong in it (techno gets no pizzicato) and takes the nearest voice it allows.
- `ending`: `button` (the last chord is choked after a beat), `ring` (it dies away, with a bell arpeggio) or `stinger` (two notes climb into it).
- `lift`: `true` raises the last hook a whole tone (pop, funk, arcade, jazz and rocksteady).
- On a scene, `"music": { "energy": 0.9, "emotion": "triumphant" }` overrides what the build reads from it. Use it where the story turns harder than the kind of scene suggests.

The finished soundtrack (voice, effects and music) is set to -14 LUFS with true peaks under -1 dBTP.

**Music takes.** Leave `take` out by default: the seed picks a performance for the whole reel. To compare the same tune, keep `seed` fixed and set `"music": { "style": "deephouse", "seed": "x#9", "take": "open" }`. For deep house, `tight` is drier and pumps harder, and `open` has a brighter pluck and longer tails; `warm` sits between them. All styles support these takes, including with `"synth": true`. The take changes the playing and mix, not the notes, tempo or cuts.

**The script:**
- Every line must be true to the diff. Quote real code; invent jokes, never facts. Do not claim a hop, endpoint or version you have not seen in the diff.
- Value before evidence: the user-facing payoff lands in the hook and the first scene; code is the evidence.
- Speak like an engineer briefing a reviewer: the change, the condition, what is unchanged, and what to check. Plain spoken English, short sentences, active voice, about 20 words a sentence at most. A phrase of colour is fine when it carries a fact.
- Mood beats are allowed: a frame with no `lines` (give it `hold` seconds) can open the reel or bridge two beats with kinetic type, one image of the change and the music. A mood beat makes no claim the hook does not already make.
- A flag, a config value or a setting is never a character and never speaks. It is a toggle the team uses: "turn the flag off", not "flip me back". Personify services only, and only when the device calls for it.
- Every beat has a job: it changes what the viewer understands, moves the request along, or raises the stakes.
- The last spoken line names the reviewer's check (for example: flag off, crop unchanged, error toasts).
- Concrete over vague: say "a 40 MB upload is still refused", not "robust". Never use "seamless", "robust", "powerful", "simply", "just" or "leverage".
- Flag defaults, rollout order ("X is next") and "identical" or "same message" claims need a line in the diff or the PR body; otherwise cut them or soften them. On-screen labels must not contradict what is said.
- Never read numbers, paths or identifiers aloud. Put them on screen and say what they mean.
- No customer data. Personas are generic ("A photographer"), never a real person or organisation.
- Give each actor its own voice. British: `bf_emma`, `bf_isabella`, `bm_george`. American: `af_nova`, `af_heart`, `am_adam`, `am_michael`.
- Every sound effect sits on something the viewer sees happen: an item landing, a toggle moving, a tick drawing. Give a line `"sfx": [{ "name": "pop", "word": "BFF", "offset": 0.3 }]` to land it on a spoken word, or `"at"` (a fraction of the line). Small: `pop`, `click`, `click-soft`, `ping`, `typing`, `key-press`, `whoosh-short`, `glitch`, `error`. Big (they fill the room): `chime`, `sparkle`, `notification`, `riser`, `impact-bass`, `whoosh-cinematic`. A scene that arrives by `push`, `push-up`, `wipe`, `blinds`, `zoom` or `blur` gets a short whoosh automatically and `glitch` a glitch; a `cut`, `dip`, `iris` or `light-leak` stays dry, because the procedural bed already marks cuts on the beat.
- **The effect budget.** Fewer, better-placed effects. The build drops any cue that breaks a rule, logs it (`reel: dropped sfx ...`), and places a line's own cues before automatic ones: the same small effect twice within 1.2 s (except `ping`, whose repeats step through the chord, for a run of ticks), the same big effect within 8 s, more than 3 effects in 2 s, more than one big effect in 6 s, or more big effects than max(2, total seconds / 15). Treat a drop as a note on the script, not noise: move or cut the cue.
- **The mix.** Effects play at one loudness: each file is measured once (its loudest 400 ms, cached by content), gained to -18 LUFS times its `vol` (default 0.35, at most 4x), mixed into one stem, ducked under the voice and limited. `vol` therefore means the same for every effect.
- **In key.** `ping`, `chime` and `sparkle` are written for each reel as soft glass bells in the bed's key (the tonic, third and fifth), three variants each; a cue that plays again takes the next variant. Without a procedural bed they are written in C major.

**Built-in scenes (the fallback).** When time is short, or a change fits one exactly, a scene can use a built-in renderer instead of a frame. They draw at 1920x1080, take the seeded `look` (`studio`, `blueprint`, `paper`, `iso`, `riso`, `terminal`, `ink`, `dusk`, `notebook`, `whiteboard`, `infographic`, `diorama`; `gnome95` by name only), and can mix with frames in one reel. `reel/examples/*.json` holds one reel per renderer.

| Scene | Use it for |
|---|---|
| `flow` | The mechanism, drawn and run. `nodes` (`id`, `label`, grid `x`/`y`, optional `role` and `kind`: `switch` or `store`) and `edges` (`id`, `from`, `to`, `label`, `role`). Each line's `do` runs actions at a fraction of the line (`at`): `travel`, `draw`, `retire`, `switch`, `reply` and `fill`, `morph`, `pulse`, `note`. |
| `cast` | Parts of the system talk about who now does what. Roles: `neutral`, `changed`, `added`, `removed`, `flag`. A line can `carry` a labelled parcel, `enter`, or `dim`. `"stage": "theatre"` is for humour reels only. |
| `story` | A parable on storybook pages, with `moral` and `picture` (`hills`, `road`, `fork`, `flag`, `messenger`, `castle`) per line. |
| `concept` | One everyday metaphor (`kind`: `counter`, `basket`, `pan`, `fill`, `carousel`, `stack`, `points`, `gate`, `translate`; `labels`), one step per spoken line. |
| `custom` | `"name": "bus-diversion"`: a bus map with a diversion sign. For other artwork use a `frame`. |
| `code` | Real hunks on a code surface: `file`, `stats` (`{ add, del }`), and per line a `diff` of 1-12 real lines starting with `+`, `-` or a space. |
| `board` | A narrator chalks the key facts; `box` the takeaway line. |
| `user` | A generic persona shows what a user sees now (`screen.before`, `screen.after`, `screen.action` for a line with `"show": "after"`). |
| `card` | The closing headline (a callback to the hook), one sub-line, and an optional `start_here` file. |

**Humour, only on request.** With `"tone": "humour"`, deal with `--humour` and pair one world with one comedic frame: a traffic bulletin, a courtroom, a quiz show, mission control, a noir case file, an estate agent's tour, a snooker whisper, a royal proclamation, or any frame that lands for this change. Write the script in that voice, still to the engineer-accurate rules. `humour.genre` picks one bundled overlay: `sportscast`, `nature-doc`, `heist`, `auction`, `wrestling`, `bakeoff`, `awards`, `mecha`, `trailer` or `traffic-news`; leave it out and the seed picks one. Use exactly one frame per reel; pop-culture riffs go in the script as genre parody, never quoting or copying a real film, show or character. Jokes sit on top of true facts; never use humour unprompted. See `reel/examples/humour-sportscast.json` and `reel/examples/humour-traffic-news.json`.

**Build and check:**

```bash
node reel/build-reel.mjs reel.json frames --silent --snapshot 2,8,14,22,30   # quick PNG check, under a minute
node reel/build-reel.mjs reel.json reel.mp4                                  # the real render
```

`--silent` estimates when each word is spoken. Real voices speak at their own pace, so cues move, and objects placed on cues can meet. Before the real render, run one voiced snapshot at the busy moments and fix what it marks. It costs one voice pass.

Pick snapshot times inside each scene and across each transition, and look at `frames/contact-sheet*.jpg` before the full render. Snapshot lint outlines overlapping and off-screen native text in red and names characters no font has (`REEL_LINT=0` disables it). Inspect the sheet for wrong cue timing, intersections, illegible labels and cut-off content too. The render never draws lint. `REEL_KEEP=1` retains the private local plan for debugging; remove it after inspection. The build strips any Gemini, Google, HeyGen, HyperFrames, ElevenLabs or OpenAI key from its environment, so no frame or text leaves the machine.

**Attach** (no browser needed). Read the current body first, because `--body-file` replaces it. Put the reel after the diagram as `![Change reel](./reel.mp4)`, then run from the folder that holds both files:

```bash
gh pr edit "$PR" --body-file ./body.md --attach ./reel.mp4
```

`gh` uploads the file and rewrites the reference, and GitHub shows a video player. `gh pr create ... --attach ./reel.mp4` works the same way for a new PR.

GitHub refuses videos over 10 MB in repositories on free plans (100 MB on paid plans), so the default budget is 9.5 MB. Short reels use a capped single encode when the bitrate allows it. Tighter budgets and oversized results use two passes. For a paid-plan repository set `"maxMB"` in the reel (or `REEL_MAX_MB`) to spend more; 1000 or more keeps the unfitted master.

## 6. UI recording (with consent)

A reel explains the mechanism. A UI recording shows the real change working. When the change has a visual element (anything a user sees looks or behaves differently), offer a recording as well. It can sit beside a reel, or stand alone for a purely visual change that gets no diagram.

**Find a way to run it.** Use the first that applies:
1. **A manual-testing skill is installed** (any skill whose description covers manually testing a ticket or PR): offer to invoke it. Start recording when it reaches the step that exercises the change, and stop when that step ends. It owns the environment, sign-in and its own report; this skill only takes the recording.
2. **The PR has a preview deployment:** a bot comment or check on the PR links it (`gh pr view <n> --json comments`). Wait until it deploys the PR's latest commit.
3. **The repo runs locally:** a dev-server script (`dev` or `start` in `package.json`) or run steps in the README. Offer to start it, or use the one the engineer already has running.

If none applies, skip the recording and say why in one line.

**Ask first, every time.** "This change is visible in the UI. Can I run it in Chrome on <the PR viewer / your local dev server>, test it, and record a short video for the PR? Chrome downloads the recording to your Downloads folder." Make no recording without a clear yes. If the engineer says no, or Claude in Chrome is not connected, say so in one line and continue without one.

**Safe to record:** never production. Use test accounts and test data only, so no customer data is on screen. If the page needs a sign-in, a manual-testing skill's own sign-in helper or the engineer does it; never type credentials yourself.

**Record:**
1. Call `tabs_context_mcp`, then open a new tab on the page that changed (with a manual-testing skill, use the tab it drives).
2. `gif_creator` `start_recording`, then take a screenshot so the first frame is the starting state.
3. Do the one flow that shows the change: the starting state, the action, and the result. Pause on the result. Keep it to 10-30 seconds, one take. If the change fixes a bug, show the step that used to fail.
4. Take a screenshot, then `stop_recording`.
5. `export` with `download: true`, `filename: "ui-<pr>.gif"`, and `options: { showWatermark: false, showProgressBar: false }`. Keep the click indicators and action labels: they show the reviewer what was clicked.

**Convert and check.** GitHub plays MP4 inline and it is far smaller than the GIF:

```bash
ffmpeg -v error -i ~/Downloads/ui-<pr>.gif -c:v libx264 -crf 28 -preset slow -movflags +faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" ui-<pr>.mp4
ffmpeg -v error -i ui-<pr>.mp4 -vf "fps=1/3,scale=480:-1,tile=4x2" -frames:v 1 ui-check.jpg
```

Look at `ui-check.jpg` before you attach. If a frame shows personal data, a customer's details, or the wrong state, record again; do not attach it.

**Attach** under **Testing**, with the host and commit it was recorded against:

```markdown
Recorded on the PR preview at `a1b2c3d`:

![UI recording](./ui-<pr>.mp4)
```

Attach it with the reel in the same `gh pr edit ... --attach ./ui-<pr>.mp4` call. If the recording failed a step, say what failed in **Testing** instead of attaching a video that hides it.

**Design receipt.** When a visible UI change has a Figma design (a Figma link in the PR, the ticket or the conversation), put the design and the build side by side, so the reviewer judges the differences instead of hunting for them:
1. **The design.** With the Figma MCP server, open a session (`create_session`) and take the frame's screenshot (`get_screenshot`). Save it as `design.png`. If the server is not connected, say so in one line and skip the receipt.
2. **The build.** Take the same state from the manual-testing skill's screenshot, or a Claude in Chrome screenshot on the same page you recorded. Save it as `built.png`. Same safe-to-record rules: test data only.
3. **Join them** at one height:

   ```bash
   ffmpeg -v error -i design.png -i built.png -filter_complex "[0]scale=-2:900[a];[1]scale=-2:900[b];[a][b]hstack" design-receipt.png
   ```
4. **List each difference** under the image, one line each, marked **on purpose** (with the reason) or **follow-up** (with a ticket or "not tracked yet"). Do not list differences that only come from test data. If there are none, say "Matches the design".

Attach it under **Testing** with the recording (`--attach ./design-receipt.png`).
