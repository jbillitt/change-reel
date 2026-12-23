# Film and reel generation notes

Both formats use `build-reel.mjs` -> `native-film.mjs` -> `native-world.mjs` -> Rust `film`. Use `world.play` for staged scenes. Raw object worlds and 2D code/checklist panels are separate; they do not get character rigs or automatic placement.

## Build and test

Run from this directory. Use a scratch output directory, not the skill folder.

```powershell
node setup.mjs --check
# If the renderer is missing or outdated, run node setup.mjs.
$out = Join-Path $env:TEMP 'reel-review'
New-Item -ItemType Directory -Force $out | Out-Null
$env:REEL_NO_HISTORY = '1'
node pick-scenario.mjs --pattern queue --seed review --no-history
node build-reel.mjs examples\films\dispatch.json "$out\dispatch.mp4"
node build-reel.mjs examples\films\mockumentary.json "$out\mockumentary.mp4"
node build-reel.mjs examples\plays\reel.json "$out\post-room.mp4"
node check.mjs                       # every test (JS, Rust, Python), side by side; add js, rust or python for one suite
node review.mjs --out "$out\review"  # nine frames of every example film on contact sheets, with the staging notes
node review.mjs --bench dispatch     # median of three full renders
```

For native-only work run `cargo build --release --locked --bin film` and `cargo test --locked` in `native`. On Windows use the `stable-x86_64-pc-windows-msvc` toolchain; the gnu toolchain lacks a working `dlltool`. The `--scene-api` probe prints the scene version and a hash of the renderer's source (`native/build.rs`); `setup.mjs` computes the same hash, so any source change makes the old binary stale. Bump the version on both sides for incompatible changes. `native/assets/skin.ptex` is the Material Maker source for `skin.png` (red: pigment, green: roughness), which Rust embeds; rebuild after changing it. Material Maker is not a runtime dependency.

## Directing a scene

- The picker suggests shot sequences, not finished scripts. Keep the visual metaphor faithful to the diff. `dispatch.json` shows a queue from parcel height, then overhead as nine jobs split into three lanes, then the workers and a close reaction. Keep counts and screen direction legible without narration.
- Keep actor IDs, performer and overrides the same across scenes. `people.mjs` casts and dresses people, `robots.mjs` and `animals.mjs` build the rest, and the reel seed picks variations.
- `native-play.mjs` resolves shared marks and expands formations at scene set-up. Unplaced individuals in an ensemble turn on automatic blocking. Explicit positions and locked cameras win. Use `blocking: "manual"` for older staging.
- Check the start, midpoint and end of every regroup. Slots follow input order, not shortest paths. Yaw rotates positions, not faces. Rehearsal warnings sample faces and footprints, not hands, walls or swept paths. Silent previews estimate word times; repeat with voices before delivery.
- Brows respond to `sceptical` and `startled`, not to speech or blinking. In `dispatch.json`, the last line has a single asymmetric lift on "fourth".
- Dialogue compiles word times into seekable lip seals, rounded and spread shapes. Local synthesis also measures a smoothed 50 Hz envelope on the chosen dry voice. This approximates English speech, not phoneme alignment. Silent and HTTP takes use estimated timings. Do not add a looping `talk` for dialogue.
- `at` starts a gesture; allow about 0.2 s of lead for a normal reaction. `until` settles a gesture or lands a move on a cue. `walk` needs horizontal travel; `hop` can stay in place. The default gnu and duck close-ups allow for the forward eye position; custom cameras still need inspection.
- Rehearsal compares each cut with the shot before it: a line cross between two actors, a jump cut (same subject, under 20 degrees and under 30% size change) and a speaking face under the caption band. With two actors the line check compares the camera's side of the line between them; with three or more it flags two actors in frame in both shots who swap left and right. Both skip overhead cameras. Rehearsal also flags a camera inside an actor, or under 1.1 m inside a set obstacle. Sets do not describe their walls, so a camera behind a wall is not caught. `eyelines` adds listener looks from the line times; authored looks win. A `kicker` re-aims the unshadowed rim per camera and keeps its highlight off level surfaces.
- Scene API 4 adds GPU crowds (`swarm`). A crowd draw sets the instance index's top bit; 11 bits name the object and 20 bits the member, so one draw holds up to 1,048,576 members and a play up to 2,048 crowd objects (crowds are staged first for that reason). `lit.wgsl` `member()` places each member from hashes: layouts field, stands, stream, cloud and heap. Per sample, `crowds` tuples carry time, the shown count and the bob height; members past `shown` scale to zero. Crowd geometry bakes its size in, so the model matrix stays unscaled and member offsets stay isotropic. Finish 7 gives the head of a rigid crowd figure a skin tone.
- A crowd of `person` or `soldier` is people: `multitude` in `native-cast.mjs` dresses seven, poses each three times (waiting, then two excited poses) and `people.rs` freezes and thins them to four details. `troupe.rs` repeats `member()`'s placing on the CPU, drops whoever is out of the picture and picks each one's detail by height in pixels, inside a triangle budget. Change the placing in both files together.
- Hands work to targets. `GRIPS` holds glasses upright, `TOUCH` names marks on the face, `grip` in `native-play.mjs` drives both hands and the shaft through a golf stroke, and `clearOf` keeps arms outside the trunk. Add a mark or a path rather than hand-tuned joint angles.
- Props offer seats with `b.seat(node, [x, y, z])`; give one to any new furniture. Doors are holes: pass `doors` to `room()` and it cuts the wall, its obstacle and a dim hall behind.
- Poses have momentum: `posture()` says where a body is meant to be and `state()` returns `eased()` (acting.mjs), a weighted mean of that over the moments round now, sampled on a 30 Hz grid. So moves blend whatever order they come in. `BRISK` gestures keep more of their snap. Write new gestures as plain targets; do not hand-blend them. `idle()` keeps heads moving.
- `physics.mjs` (Rapier) runs once per scene and is read back by time. `crowdOut` turns walkers aside from other people, `holeOut` flies and rolls a ball into a cup. Seated, riding and scripted people are left out of the crowd.
- Walks: `hipSink` plans the hips for the whole walk: high over a nearly straight standing leg, a dip of a centimetre or two as the other heel lands. Level hips look like creeping on bent knees; hips that follow the legs bounce. `STEPS` is tuned for the cruising speed, which `EASE.stride` puts about 18% over the average.
- Hands: a gesture sends a hand to a place (`HAND` and `reach` in acting.mjs) with a direction for the fingers and the palm, and the arm solves for it. Posing the arm by its angles instead lifts the elbows and leaves the wrist dead. Goals stack in order, so gestures run into each other. Creatures and blobs keep the angles.
- Rooms: `room()` in native-sets.mjs builds four walls, skirting and a ceiling; `front`, `left` and `right` list what hangs on each wall (`WALL`). The front wall and ceiling are `b.wild(...)`: solid for a reverse angle, moved away for any shot whose lens goes behind them, and marked `ghost` so they never block the key light.
- Extras: a set returns `extras`, each with `at`, and `with` (a partner), `busy` (gestures to repeat) or `route` (a walk there and back). `b.stage.inTheWay` drops them per shot. Rehearsal ignores them.
- Clubs: `carryClub` stands a club under the hands at rest and puts it on the shoulder for a walk; `hands` lets a new hold take over from the last.
- Hats are garments cut by `tools/bake_hats.py` from the cast's average skull, tied point by point to the scalp, with painted pictures and reliefs. `HATTERY` in `people.mjs` gives their colours and materials. `under` (the hat's line over the head joint, and its slope) presses hair onto the skull beneath; `hem` below zero tucks shoe tops under trousers.
- `critique.mjs` is the staging critic the build runs before rendering. Its thresholds are taste, not physics: change them with care, and keep `scenarios.test.mjs` "every example film passes" green by fixing the film, not the rule.
- Rehearsal now auditions authored plays too (`rehearse: true`), tries the far side of a pair's line, and penalises a wall between camera and subject. Walls come from `room()` and the tent (`b.walls`, 2D segments); outdoor sets record none. Shots with `move` or `from` are not auditioned, and their aim is fixed at the shot's start, so a `from` shot on someone who is about to move frames where they were.
- `acting.mjs` gives every person a resting stance, a slow weight shift with planted feet, and hand strokes on the stressed words of their own line. An authored gesture or a held prop wins. A cast member's `stance: "none"` turns it off.
- An authored `side` is kept unless the shot hides its subject, shows a speaker's back, or puts a body or prop across the lens; it then swings to the nearest clear angle. `locked: true` on the shot stops that, and stops the camera following an actor who moves.
- Line of sight treats boxes, cylinders and spheres as solid. Lathes, translucent things (a UFO's beam) and crowds are not checked: look at the sheet.
- Light shafts (`haze`, per mood) take ten shadow taps in the half-size occlusion pass. A soft lamp by the lens (`fill`) keeps faces readable. Both are off for cel and palette looks and in space.
- Eyelines skip listeners further than `earshot` (12 m) from the speaker's mark. It uses marks, not live positions, because a speaker may not be compiled yet.
- Scene API 3 adds ambient occlusion (`occlusion`, default 0.8 for plays, 0 for raw worlds): a half-size depth prepass and a twelve-tap pass, once a frame. It is screen-space: surfaces outside the frame cast none, and glass is not in the prepass.
- People are CC0 MakeHuman bodies, baked by `tools/bake_people.py` into `native/assets/people` (about 14 MB, committed). `people.mjs` picks the person, clothes and hair, and gives the rig; `people.rs` and `skin.wgsl` pose them on the GPU. The bake refuses a file whose own header is not CC0, and drops the skin under clothes. People and humanoid robots share one skeleton (`RIG`).
- A garment has numbered colour regions (lapel, shirt, tie, buttons). A colour list shorter than its regions repeats the last colour, so name every region.
- Surface finishes: 1 weave, 2 stone, 6 fur, 7 crowd skin, 12 skin, 13 eye, 14 garment, 15 hair, 16 teeth, 20 and up ground (grass, sand, asphalt, plaster, concrete, boards, carpet, tiles). Ground patterns are in world metres.
- A bump map can tip a normal past the edge of sight, and rough surfaces must not mirror the sun's disc: `seen_from` and `sky_seen` in `lit.wgsl` stop both. Without them, cloth and noses get white specks.
- Depth of field is one pass after the scene (`defocus`), so it costs no shutter samples. A quiet shot drops to two samples when nothing moves a third of a pixel.
- `solids.mjs` has the shapes to build with: `shell` (rounded forms), `loft` (limbs, bodies, handles) and `crag` (rock). `scenery.mjs` has trees, rocks, mountains, houses and cars. Prefer these to boxes for anything the camera gets near.

## Performance

- Phonon and Chatterbox reuse Whisper-verified takes, word timings and mouth levels from `~/.cache/pr-reel/verified-lines` (local, 256 MiB, oldest evicted first). These files contain spoken PR content. `REEL_TTS_CACHE=0` bypasses reads and writes; it does not delete entries. Changed dialogue, voice or engine gets a new check, and a "closest of 3" take is never cached.
- Frames stream from Node into bounded Rust queues (up to five workers). The single-pass encoder uses at most eight video threads.
- Ambient occlusion costs roughly 1-6% of a whole build. Drawing it per shutter sample cost 29%, so it runs once a frame at half size.
- Batching 1,000 crowd extras into four draws did not speed up the render, so it was removed. Isolate transform generation, JSON transfer and GPU work before trying GPU-resident animation.
- When timing an engine change, alternate the order of runs: a build that follows a long one runs slower. Compare medians of the same shot, audio and resolution, and investigate any increase over 10%.

## Picker and music

- There is one mode. Every pitch gets a genre (`PLAYS`), a scene variant (`variants.mjs`: scene, blocking, `needs`) and a comic engine; the precise pitch also gets a telling. A new genre needs a `PLAYS` row and at least one variant, or `scenarios.test.mjs` fails.
- `pick-scenario.mjs` builds each pitch outwards from its event using `EVENT_STAGING`, `FRAMING_RULES` and `LOOK_RULES` in `scenarios.mjs`; add an event, composition or look there and give it a row. It also deals a `music` cue (style, emotion arc, lead and arrangement) from `MUSIC_RULES`.
- The build logs every dealt axis to `~/.cache/pr-reel/history.json`; set `REEL_NO_HISTORY=1` for test and timing renders.
- `music_procedural.py --arc` takes the story's energy and emotion per scene from `build-reel.mjs`, and `--speech` the narration spans. Without them a bed plays its seeded song form, as before.
- `tunes.py` is the songbook: hand-written hooks and verses with their own chords, two or three a style (none for techno). No reel plays one as written. About three seeds in four get a new tune (`compose`): the rhythm comes from one song in the style, the shape of the line from any song, the chords from another, snapped to chord tones, and the easiest to hum of sixteen drafts wins. The rest use the phrase generator. `--tune NAME` plays a song as written, `--tune none` forces the generator. `test_music.py` checks that seeds do not repeat a hook or copy the book.
- `critique.mjs` reads the script as well as the staging: `story` (want, obstacle, turn, button), interviews, and lines of one length.
- The skill trials in `../evals/evals.json` cover dialogue and creature direction; grade the play and the review instructions separately from visual quality.


## Open notes from the review artefacts (2026-12-16)

Feedback lives in two artefacts' `feedback` collections: the first review (slug f7b7a864-e506-4c0b-86c1-d9cf66b4bc30, 79 notes) and "Change Reel 3.1" (slug 702f709e-0c5a-443b-9073-57226da5d489). Render with `REEL_NO_HISTORY=1 node build-reel.mjs <spec> <out>.mp4`, check a contact sheet of frames across the film (not three stills), then publish to the 3.1 artefact's `v2/` and its `/*REMADE*/` rows.

Done this round: golf swing and hole in one, dribble, round football, two typists at one keyboard, upright draining pints and sips, a bubbling beaker in Eureka, medieval music, the promised-action critic rule, dealt openings and the samey-opening critic rule. Eureka is published.

Round 3 (also done, re-rendered and published): sportscast stadium (`terrace` prop under each `stands` swarm) and fans in team shirts; typing hands reach the keys; pints go to the lips when sipping.

Background render queue (scratchpad `reelq/`, under %TEMP%\claude\s\567221972398\scratchpad): `worker.mjs` renders every queued spec in `status.json` (critic-gated, no --draft) to `v3/<name>-<stamp>.mp4` plus a contact sheet; `serve.mjs` serves http://127.0.0.1:8765/ where films slot in as they finish. Restart: `node serve.mjs <dir>` and `node worker.mjs <dir>`; queue more by appending `{name, spec, caption, status:'queued'}`. It cannot publish to the artefact (only Claude's publish tool can): next session, copy finished `v3/` files into the artefact and its REMADE rows. Feedback marked done: golf, sportscast, enhance, dive bar. Eureka has a newer note, still open. Shakespeare now asks for `music.style: 'medieval'`.
Angry mob: the doors open and light spills out, but the clerk (now starting inside at z -7.8, walking `through`) still does not appear; check whether the town-hall wall or floor height hides him. Rehearsal now reports scenery between the lens and a subject, so start there.
Storyboarding new specs (the ~22 genre reworks, the ~40 un-rendered genres) needs a Claude session: author gen3 specs from variants.mjs, run the critic, then add them to the queue.

Still to do (newest notes first):
- Shakespeare: medieval music (set `music.style: 'medieval'` in the film), the parcel zooms for no reason (a pop/scale key on the prop), the fight teleports (combat closes to 1.2 m in one jump; ease it as a step-in), and more celebration gestures.
- Traffic news: cars are two boxes. Build varied car bodies (hatchback, van, saloon, lorry; wheels, windows, lights) for the `car` swarm figure and kit.
- Abduction: eerie "X-files" music.
- Ghost tour: the grey boxes make no sense; the ghost needs an actor model (a pale, glowing, see-through person, not a blob); the haunted stairs go nowhere (add a landing); more dramatic close-ups.
- Red string: the house set is missing its roof and walls; one shot is blocked and misses his head; he shakes (`manic`) into the desks. Collision: shaking and gestures must not push a body through furniture.
- Small-town soap: the stranger clips through chairs. Walk routing must treat seats as obstacles.
- Angry mob: nobody comes out of the town-hall doors; open them and bring the mayor out.
- BMX: wheels are oriented wrong (spin axis) and the rider does not pedal; add a pedal cycle to the `ride` gesture.
- Example films still carry about 50 staging notes (`review.mjs` lists them). The worst: shakespeare shots 2, 3 and 14, bakeoff shots 1 and 2, battle shot 5 (a sword across the face).
- First-review notes not yet done: awards (a stage, a seated crowd, a crowd in clothes, not "topless"), birthday (unwrap a present), circus (juggling, high wire, clown make-up, inside a big top), estate agent (a real house exterior), runway as a wrestling entrance, wrestling (ring, crowd, outfits), safety brief (construction site, unsafe things behind), sci-fi anthology (a trope), silent slapstick (real slapstick, varied by seed), snooker (rework), soap (louder, more dramatic), spy brief (laptop self-destructs; a second, tuxedo-style briefing variant), staff meal, theme park (no watching crowd), trailer ("In a world where..." voice, "coming to a cinema near you"), trucker (dirt road, forest, night; the red wall), unboxing, urbex (explore together, eerie), weather (a studio with a weather map, pointing at it), weather front (ride inside the front over the globe), wildlife expedition (an expedition, and music that sounds broken), wine tasting (wines, no chef or robot), the RPG quest scene itself (orcs, out on the road) and the symmetry comedy scene.
- About 40 genres from the first review have engine fixes but no re-render yet (the list is in the first artefact's notes). Author gen3 specs for them and render in one batch.
