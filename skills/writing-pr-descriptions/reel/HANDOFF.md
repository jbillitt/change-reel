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
& "$HOME\.cache\pr-reel\venv\Scripts\python.exe" -m unittest test_tts_common test_music
node --test native-play.test.mjs motion.test.mjs build-reel.test.mjs scenarios.test.mjs
```

For native-only work run `cargo build --release --locked --bin film` and `cargo test --locked` in `native`. On Windows use the `stable-x86_64-pc-windows-msvc` toolchain; the gnu toolchain lacks a working `dlltool`. The `--scene-api` probe in `film.rs` and `setup.mjs` rejects older binaries: bump both sides together for incompatible changes. `native/assets/skin.ptex` is the Material Maker source for `skin.png` (red: pigment, green: roughness), which Rust embeds; rebuild after changing it. Material Maker is not a runtime dependency.

## Directing a scene

- The picker suggests shot sequences, not finished scripts. Keep the visual metaphor faithful to the diff. `dispatch.json` shows a queue from parcel height, then overhead as nine jobs split into three lanes, then the workers and a close reaction. Keep counts and screen direction legible without narration.
- Keep actor IDs, performer and overrides the same across scenes. `native-cast.mjs`, `portrait.mjs` and `costumes.mjs` govern appearance; the reel seed picks variations. The closest shot sets an actor's detail for that play; use `hero` or `extra` only when needed.
- `native-play.mjs` resolves shared marks and expands formations at scene set-up. Unplaced individuals in an ensemble turn on automatic blocking. Explicit positions and locked cameras win. Use `blocking: "manual"` for older staging.
- Check the start, midpoint and end of every regroup. Slots follow input order, not shortest paths. Yaw rotates positions, not faces. Rehearsal warnings sample faces and footprints, not hands, walls or swept paths. Silent previews estimate word times; repeat with voices before delivery.
- Brows respond to `sceptical` and `startled`, not to speech or blinking. In `dispatch.json`, the last line has a single asymmetric lift on "fourth".
- Dialogue compiles word times into seekable lip seals, rounded and spread shapes. Local synthesis also measures a smoothed 50 Hz envelope on the chosen dry voice. This approximates English speech, not phoneme alignment. Silent and HTTP takes use estimated timings. Do not add a looping `talk` for dialogue.
- `at` starts a gesture; allow about 0.2 s of lead for a normal reaction. `until` settles a gesture or lands a move on a cue. `walk` needs horizontal travel; `hop` can stay in place. The default gnu and duck close-ups allow for the forward eye position; custom cameras still need inspection.
- Rehearsal compares each cut with the shot before it: a line cross between two actors, a jump cut (same subject, under 20 degrees and under 30% size change) and a speaking face under the caption band. With two actors the line check compares the camera's side of the line between them; with three or more it flags two actors in frame in both shots who swap left and right. Both skip overhead cameras. Rehearsal also flags a camera inside an actor, or under 1.1 m inside a set obstacle. Sets do not describe their walls, so a camera behind a wall is not caught. `eyelines` adds listener looks from the line times; authored looks win. A `kicker` re-aims the unshadowed rim per camera and keeps its highlight off level surfaces.
- Scene API 4 adds GPU crowds (`swarm`). A crowd draw sets the instance index's top bit; 11 bits name the object and 20 bits the member, so one draw holds up to 1,048,576 members and a play up to 2,048 crowd objects (crowds are staged first for that reason). `lit.wgsl` `member()` places each member from hashes: layouts field, stands, stream, cloud and heap. Per sample, `crowds` tuples carry time, the shown count and the bob height; members past `shown` scale to zero. Crowd geometry bakes its size in, so the model matrix stays unscaled and member offsets stay isotropic. Finish 7 gives a `person` figure a skin-toned head.
- `critique.mjs` is the staging critic the build runs before rendering. Its thresholds are taste, not physics: change them with care, and keep `scenarios.test.mjs` "every example film passes" green by fixing the film, not the rule.
- Rehearsal now auditions authored plays too (`rehearse: true`), tries the far side of a pair's line, and penalises a wall between camera and subject. Walls come from `room()` and the tent (`b.walls`, 2D segments); outdoor sets record none. Shots with `move` or `from` are not auditioned, and their aim is fixed at the shot's start, so a `from` shot on someone who is about to move frames where they were.
- Eyelines skip listeners further than `earshot` (12 m) from the speaker's mark. It uses marks, not live positions, because a speaker may not be compiled yet.
- Scene API 3 adds ambient occlusion (`occlusion`, default 0.8 for plays, 0 for raw worlds): a half-size depth prepass and a twelve-tap pass, once a frame. It is screen-space: surfaces outside the frame cast none, and glass is not in the prepass.
- Scene API 2 generates shared hands, sleeves, trousers and pelts in `native/src/anatomy.rs`. Joint angles drive the same dual quaternion deformation in the colour and shadow passes. Hand contact, seated compression and fur fins are local approximations, not a collision solver.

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
- The skill trials in `../evals/evals.json` cover dialogue and creature direction; grade the play and the review instructions separately from visual quality.
