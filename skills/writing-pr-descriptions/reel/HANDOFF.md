# Film and reel generation handoff

Both formats use `build-reel.mjs` -> `native-film.mjs` -> `native-world.mjs` -> Rust `film`. Use `world.play` for staged scenes. Raw object worlds and 2D code/checklist panels are separate; they do not acquire character rigs or automatic placement.

## Reproduce the review

Run from this directory in PowerShell. Use a scratch output directory, not the skill folder.

```powershell
node setup.mjs --check
# If the renderer is missing or outdated, run node setup.mjs.
$out = Join-Path $env:TEMP 'reel-review'
New-Item -ItemType Directory -Force $out | Out-Null
node pick-scenario.mjs --pattern queue --seed review --no-history
node build-reel.mjs examples\films\dispatch.json "$out\dispatch.mp4"
node build-reel.mjs examples\films\mockumentary.json "$out\derek.mp4"
node build-reel.mjs examples\plays\reel.json "$out\post-room.mp4"
& "$HOME\.cache\pr-reel\venv\Scripts\python.exe" -m unittest test_tts_common
node --test native-play.test.mjs motion.test.mjs build-reel.test.mjs scenarios.test.mjs
```

For native-only work run `cargo build --release --locked --bin film` and `cargo test --locked` in `native`. On the review machine use `cargo +stable-x86_64-pc-windows-gnu` instead of plain `cargo`. The `--scene-api` probe in `film.rs` and `setup.mjs` rejects pre-upgrade binaries. Bump both sides together for incompatible changes. `native/assets/skin.ptex` is the Material Maker source. Rust embeds `skin.png` (red: pigment, green: roughness); rebuild after changing it. Material Maker is not a runtime dependency.

## Direct the scene

- The picker suggests different shot sequences, not finished scripts. Keep the visual metaphor faithful to the diff. `dispatch.json` shows a queue from parcel height, then overhead as nine jobs split into three lanes, then the workers and a close reaction. Keep counts and screen direction legible without narration.
- Keep actor IDs, performer and authored overrides consistent across scenes. `native-cast.mjs`, `portrait.mjs` and `costumes.mjs` govern appearance. The reel seed selects variations. The closest shot sets the actor's detail for that play; use `hero` or `extra` only when needed.
- `native-play.mjs` resolves shared marks and expands formations at scene setup. Unplaced individuals in ensembles enable automatic blocking. Explicit positions and locked cameras win. Use `blocking: "manual"` for legacy staging. See the skill's Cinematic plays section for layout units and cues.
- Check the start, midpoint and end of every regroup. Slots follow input order, not shortest paths. Yaw rotates positions, not faces. Rehearsal warnings sample faces and footprints, not hands, walls or swept paths. Check glasses, lip contact, sleeves, desk edges and caption clearance. Silent previews estimate word times; repeat with voices before delivery.
- Brows respond to `sceptical` and `startled`, not speech or blinking. In `dispatch.json`, watch the last line for a single asymmetric lift on "fourth". Phonon is the default. Chatterbox uses synthetic Phonon references. Whisper checks wording and returns word timings in one pass per take.
- Pass F now has voiced Derek (F01), post room (F02) and dispatch (F03), plus the silent gnu crossing (F04). Watch the pause before "Bit much", the courier arriving on "takes", the porter around 8s, and the gnu's closed lids at 4.3s. The board keeps its original shot IDs and notes; old timecodes may have shifted.
- Dialogue compiles word times into seekable lip seals, rounded and spread shapes. Local synthesis also measures a smoothed 50 Hz envelope on the selected dry voice. This approximates English speech, not phoneme alignment. Silent and HTTP takes without sidecars use estimated timings. Do not add a looping `talk` for dialogue.
- `at` starts a gesture; allow about 0.2s of lead for a normal reaction. `until` settles a gesture or lands a move on the cue. `walk` needs horizontal travel; `hop` can stay in place. Review the route against a fixed background. The default gnu and duck close-ups account for the forward eye position; custom cameras still need inspection.
- Rehearsal compares each cut with the shot before it: a line cross between two actors, a jump cut (same subject, under 20 degrees and under 30% size change) and a speaking face under the caption band. With two actors across the pair of shots the line check compares the camera's side of the line between them; with three or more it flags two actors who are in frame in both shots and swap left and right. Both skip overhead cameras. Rehearsal also flags a camera inside an actor, or a camera under 1.1 m inside a set obstacle; sets do not describe their walls, so a camera behind a wall is not caught. `eyelines` adds listener looks from the line times at set-up; authored looks win. A `kicker` re-aims the unshadowed rim per camera and sets `light.kicker`, which makes `shade` drop the rim's highlight on level surfaces so it does not glare on the lacquer stage floor.
- Scene API 3 adds ambient occlusion (`occlusion`, default 0.8 for plays, 0 for raw worlds). `lit.rs` draws a half-size single-sample depth prepass and a half-size twelve-tap pass (`occlude` in `lit.wgsl`) once a frame from the first shutter sample; `shade` reads it for ambient, rim, lamps and reflections, not the key. It is screen-space: surfaces outside the frame cast none, and glass is not in the prepass.
- Scene API 2 generates shared hands, sleeves, trousers and pelts in `native/src/anatomy.rs`. Joint angles drive the same hinge-specialised dual quaternion deformation in the colour and shadow passes. Hand contact, seated compression and fur fins are local approximations, not a collision solver or layered fur simulation. Use `detail: "extra"` for distant crowds.

## Performance and open work

Phonon and Chatterbox reuse Whisper-verified WAVs, word timings and mouth levels in `~/.cache/pr-reel/verified-lines` (local, 256 MiB, oldest writes evicted first). These files contain spoken PR content. Set `$env:REEL_TTS_CACHE = '0'` to bypass reads and writes for fresh takes; this does not delete existing entries. Changed dialogue, voice or engine gets a new check. A "closest of 3" fallback is never cached. Whisper can write "four hundred thousand" as `400,000` without triggering a retake; conflicting numbers still trigger one.

On the review laptop, two four-line Phonon batches took 17.79s and 22.52s fresh, then 0.12s and 0.16s cached. All 12 files matched byte for byte within each pair, with neither model loaded on the repeat. One full Dispatch pair with music took 25.67s then 9.74s. Dialogue-only renders matched exactly; in a separate warm pair the voice and music bed matched, but the ducked music differed (peak decoded mix difference: one 16-bit step). These are individual runs, not a render-time guarantee.

The six-second 1080p office benchmark with existing audio took about 9.4s originally. With capped encoding the fixed four-sample median was 4.06s; adaptive was 3.85s across three pairs (decoded SSIM 0.9917 between those outputs). These are local render timings, not voice generation or a guarantee for longer films. Tight budgets still use two passes. Keep ordinary sets sharp; `aperture: 0` disables lens offsets and `adaptive: false` fixes the requested sample count.

Scene API 2 streams frames from Node into bounded Rust queues (up to five workers). The single-pass encoder uses at most eight video threads. Three alternating pairs of six-second 1080p/30 renders with the same audio per pair, including scene generation and encoding but excluding synthesis, gave median office times of 3.53s before and 3.70s after, and quadruped times of 3.24s before and 2.94s after. Both met the 10% render-time tolerance. Median encoded sizes rose from 6.43 to 7.28 MB and 5.55 to 6.23 MB respectively. These are different shots from the earlier office benchmark.

The separate 1,000-extra experiment reduced 4,000 draws to four but did not improve elapsed time. The batching patch was removed. Crowd animation is not GPU-resident. Isolate transform generation, JSON transfer and GPU work before trying resident animation or distant baked performers.

Ambient occlusion, three alternating silent builds with it off and on (whole build, music included): `mockumentary.json` 35.69s to 37.87s (6%), `dispatch.json` 3.94s to 4.32s (10%). Drawing it per shutter sample cost 29% on the office film, so it is drawn once a frame. The pass now runs at half size: frames match the full-size pass at SSIM 0.998 or better, Timing it showed an order effect: a build that follows the 35s film runs about a second slower than one that follows the 4s film, whichever setting it has. Comparing builds in the same position, `mockumentary.json` costs 1% (35.38s to 35.73s) to 6% (34.44s to 36.43s) and `dispatch.json` about 5% (3.95s to 4.15s). Alternate the order when timing, and compare like positions. One voiced build of `examples/plays/reel.json` (36.6s of film) took 57.6s.

The picker (`pick-scenario.mjs`) builds each pitch outwards from its event using `EVENT_STAGING`, `FRAMING_RULES` and `LOOK_RULES` in `scenarios.mjs`; add an event, composition or look there and give it a row. The build logs every dealt axis to `~/.cache/pr-reel/history.json`; set `REEL_NO_HISTORY=1` for test and timing renders.

After the acting changes, the 6.4s silent F04 crossing (192 frames at 1080p) rendered in 3.99s, 3.30s and 3.29s on the review laptop. This is a different scene, not a repeat of the paired budget comparison. The skill trials in `../evals/evals.json` cover dialogue and creature direction; grade the actual play and the review instructions separately from visual quality.
