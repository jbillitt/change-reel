# Frame pitfalls

Mistakes that real reels made. Read this before you write a frame, and add to it when a contact sheet or a render catches something new. Each entry is the symptom, the cause and the fix.

## Motion and timing

- **A callout appears before the voice names it.** Its time was guessed. Give the layer, shot or object a speech cue: `{"line": 1, "word": "resize"}`.
- **A frame differs between two renders, or between a snapshot and the film.** It counted frames or used `Math.random` or `Date.now`. Draw every frame from its time `t` alone; render workers can paint frames out of order.
- **Two objects on one path pass through each other in the render, but not in the silent snapshots.** They were placed by cue times, and the real voice put two cues closer together than the estimate. Space objects by their size, and run one voiced snapshot before the real render.
- **A title that crossfades into the next one shows both at once.** The old one has no `end`. End it where the new one starts.
- **Type smears when the camera moves.** It was drawn inside the 3D world. Project a label from its 3D point and draw it as a layer.

## Lit 3D worlds

- **Everything looks like grey plastic.** The objects have a colour and no `material`. Name one, and give large surfaces `wood` or `paper`.
- **Glass hazes the dial or label behind it.** It is too opaque. Use `material: "glass"` on a thin sheet.
- **A prop floats.** Its `position` is its centre, not its base. Raise it by half its height, then check the shadow at both ends of the move.
- **An annotation lands on the wrong side.** Its 3D point is behind the camera. Keep anchors in front of it for the whole shot.
- **Tags laid side by side run into each other.** They share one width. Size each tag to its own text.

- **A play shot shows a wall, a streaked smear or plain paper.** A `side` angle swung the camera through a wall (the office has walls at x = -9 and z = -6). Place the eye with `from` when the subject stands near a wall.
- **An actor who moves on a cut is not in the new shot.** A shot frames its subject when it starts, so an actor that jumps at the same instant is framed where they were. Move them during the previous shot, out of its view, and aim the new shot at a point: `"on": [x, y, z], "aimY": 0`.
- **A long walk swallows a later move.** A walk lasts its distance over 1.35 m/s, and a move that starts while it runs is lost. Give the walk `"for"` so it ends before the next move.
- **Two actors swap sides of the screen on a reverse angle.** Both singles used the same `side`, so the second camera crossed the line between them. Mirror the sign of `side` on the reverse angle; `"rehearse": true` names the shot.
- **A bright patch sits on the floor behind the subject.** A rim light aimed towards the camera mirrors off a glossy floor (the `stage`) at a grazing angle. A `kicker` no longer does this: the renderer keeps its highlight off level surfaces. A hand-set `rim` still can, so lower it or raise its elevation.
- **The frame is a blank wall of one colour on the `rooftop`.** The set is a house, and a ground-level `at` such as `[1, 0]` is inside it. Leave `at` out or use a mark (`centre`, `left`, `right`, `up-left`, `up-right`), which stand on the near slope. For another spot give a height: the slope is `5.2 + 0.71 * (3.5 - |z|)` plus the tiles, so `[-1.2, 6.15, 2.3]` stands on it and a lower value sinks the feet in.
- **A crowd of props lands on the floor beside the furniture.** `layout` lays out at ground level. Place each prop on a surface with an `[x, y, z]` `at`.

- **White specks on cloth or a nose.** A rough surface mirrored the sun. See the finishes note in `HANDOFF.md`.
- **Buttons, cuffs or a tie in the wrong colour.** The garment's colour list was shorter than its regions, so the last colour ran on. Name every region in `people.mjs`.
- **A prop detail is missing.** It is inside the thing behind it. The necks of the bar's bottles were buried in the back panel.
- **Somebody sits on thin air.** No free seat was within 1.5 m when they sat. Put a chair or a crate behind them, or walk them to one. Rehearsal says `sits with no seat within reach`.
- **The renderer stops with `Parent device is lost`.** One pass drew too much and the GPU gave up. Crowds of people keep to a triangle budget (`troupe.rs`); look for a heavy mesh repeated by another crowd figure or a large `count`.
- **A held thing goes through the floor.** Give it a node that knows its hand's height, as `golfClub` in `native-cast.mjs` does, instead of a fixed angle.

## Layout

- **Text sits under the captions.** Captions are drawn in the bottom 165 pixels. Keep content above them, or set `"captions": false` on the scene.
- **A label is cut by the frame edge after a push-in.** The zoom moved it out. Check the edges at the end of the move, not the start; the snapshot lint marks it.
- **The lint marks text that looks clear.** It compares text boxes and does not know that a card covers the text behind it. Confirm by eye.
- **A small box appears in place of a character.** The bundled fonts cover Latin letters and arrows, not emoji, ticks or other scripts. The snapshot log names the character. Draw it as a shape, or use a word.

- **A frame is black or shows a back.** The lens is behind a prop or a wall, or the actor turned after the cut. The build says so in a `[blocking]` note. Change `side`, or remove `locked` so the shot can find a clear angle.

## Sound and build

- **A limiter makes the mix louder.** FFmpeg's `alimiter` lifts its output back to full scale unless `level=0`.
- **A long FFmpeg filter graph breaks the Windows command line** (32,000 characters). The build moves any graph over 6,000 characters into a file.
- **Reel files appear in the skill folder.** They were written beside the skill. Write them beside the PR body in a scratch folder; generated files belong in the build folder.
- **The renderer gets slower after a change.** Raw frames are about 8 MB each. Never pass them through Node: the Rust binary feeds FFmpeg itself, as 4:2:0 converted on its workers. `REEL_PROFILE=1` prints where the frame time went.
- **A reel is refused by GitHub.** Videos over 10 MB are refused on free plans. The build fits every reel to 9.5 MB; raise `maxMB` only for a paid-plan repository.
- **A checklist panel shows another PR's checks.** Give `"native": "check"` its own `checks`; the build refuses one without.
