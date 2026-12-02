# Hexbloop

Warm, weird macOS audio mangler shaped by moon phases and the time of day.

Drop in a track or a whole folder of audio, let the lunar pipeline master and rename it, and toggle A/B right on the hexagon.

**[Get Hexbloop for Mac at hexbloop.app](https://hexbloop.app)**

| [hexbloop.app](https://hexbloop.app) | Native macOS App |
| :---: | :---: |
| ![Hexbloop storefront](screenshots/hero.png) | ![Hexbloop desktop app with hexagonal dropzone and batch playback bar](screenshots/app.png) |

## What it does
- **Lunar-shaped audio chain:** Runs files through a local SoX and FFmpeg pipeline whose character shifts with the moon phase and hour of day.
- **Batch drop & clean output:** Accepts MP3, WAV, M4A, AIFF, FLAC, and OGG; exports MP3, WAV, or FLAC with generated artwork, metadata, and collision-safe names.
- **Instant A/B compare:** Click the hexagon after processing to flip seamlessly between the original track and the processed master at the same timestamp.

## Run locally (dev)
```bash
git clone https://github.com/pibulus/hexbloop.git
cd hexbloop
npm install
npm start
```

Requires macOS (Apple Silicon) and Node 20+.

## License
Copyright (c) 2025-2026 Pablo Alvarado. All rights reserved. See [`LICENSE`](LICENSE).
