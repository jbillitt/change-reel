# change-reel

A Claude Code plugin that writes pull request descriptions a reviewer can read in five minutes.

- **Diagram, when the change earns one.** A gate decides. If it passes, you get an animated Mermaid diagram with colour that encodes added, changed and removed parts, and motion that traces one request's journey.
- **Short, plain prose.** About 80% ASD-STE100: one idea per sentence, active voice, no filler.
- **Review-request DMs.** A Slack-ready ask of 60 words or fewer.
- **Change reels.** A narrated 20-60 s video (1920x1080, 30 fps) that explains the change as motion design. A Rust renderer draws it with a bounded pool of workers, a local voice reads it, and each reel gets its own short song with a hook that follows the story: quiet where it rests, colour instruments for its mood, and a written ending. Nothing leaves your machine.
- **UI recordings.** With your consent, Claude records the changed flow in Chrome and attaches it as MP4.

## Install

```
/plugin marketplace add jbillitt/change-reel
/plugin install change-reel@change-reel
```

The skill (`writing-pr-descriptions`) triggers when you ask Claude to write or update a PR description, make a change reel, or draft a review request.

## Change reel set-up

Diagrams and prose need nothing extra. Reels need Node.js 22.12+, Python 3.12, stable Rust with a C linker (Visual Studio's C++ tools on Windows), FFmpeg and `gh` 2.99+. From the installed skill folder:

```bash
node reel/setup.mjs --check          # what is missing
node reel/setup.mjs                  # local install: the Rust renderer, a Python venv, Phonon voices, instruments
node reel/setup.mjs --natural-voices # optional: Chatterbox voices (about 3.5 GB)
```

Everything installs under `~/.cache/pr-reel`. Builds refuse remote assets, strip hosted-AI API keys from their environment, and never call hosted voice, music or video services.

Phonon and Chatterbox keep up to 256 MiB of verified narration and lip-sync data in `~/.cache/pr-reel/verified-lines`. Set `REEL_TTS_CACHE=0` to generate fresh takes without reading or writing the cache. To remove saved speech, delete that folder.

## Upgrading from 2.x

Version 3 tells every story in 3D plays. The flat scene types (`flow`, `cast`, `story`, `concept`, `custom`, `board`, `code`, `user`), flat `layers`, the `open`, `close` and `letter` frames, the bare lit worlds and the humour genre overlays are rejected with a message. Stage the beat as a play instead (`reel/examples/films` has sixteen to learn from). A frame is now a play, a `code` insert or a `check` insert, and a reel ends on a `card`. There is one mode: `tone` and `--humour` are gone, and every pitch is a genre scene with a comic engine. A staging critic refuses plays where speakers never move or face the lens, nobody crosses the set, the shots never vary, or the reel has one voice; `--draft` renders anyway for timing checks. Crowds are GPU swarms of up to a million members (`kind: "swarm"`).

## Upgrading from 1.x

Version 2 draws reels without a browser. Frames written as HTML, scene scripts and overlays are rejected with a message: redraw them as native layers or a 3D world (see the skill's section 5). Built-in scenes, looks and music settings keep working. Phonon replaces the Qwen3-TTS voices, which are gone: you can delete `~/.cache/pr-reel/venv-qwen`.

## Licence

MIT. The people in reels (bodies, skins, hair and clothes in `reel/native/assets/people`) are baked from [MakeHuman](https://github.com/makehumancommunity/makehuman) and its community asset packs, all CC0. The design references in `references/hyperframes` are from [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache-2.0). Set-up fetches the HyperFrames CLI, the Phonon voices (Apache-2.0) and the GeneralUser GS SoundFont (its licence is saved beside it); they are not bundled.
