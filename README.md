# 🔮 HEXBLOOP - CHAOS MAGIC AUDIO ENGINE

**A mystical audio processing application that transforms your audio files using lunar influences and natural cycles.**

![Hexbloop Interface](https://img.shields.io/badge/Interface-Hexagonal%20Mystical-purple) ![Moon Phase](https://img.shields.io/badge/Moon%20Phase-Influenced-blue) ![Audio Processing](https://img.shields.io/badge/Audio-Sox%20%2B%20FFmpeg-green)

| [hexbloop.app](https://hexbloop.app) | Native macOS App |
| :---: | :---: |
| ![Hexbloop website — Bloop your audio. Bless your mess.](screenshots/hero.png) | ![Hexbloop desktop app with hexagonal dropzone and batch audio bar](screenshots/app.png) |

## ✨ What is Hexbloop?

Hexbloop is a **chaos magic audio engine** that enhances your audio files with mystical digital processing influenced by natural forces. Originally built in Swift for macOS, this Electron version breaks free from Apple's sandboxing restrictions while preserving all the mystical functionality.

### 🌙 The Magic Behind the Processing

- **Moon Phase Influences**: Audio processing parameters change based on the current lunar cycle
- **Time-Based Variations**: Different processing styles for night, morning, and evening
- **Mystical Name Generation**: Each processed file gets a unique name with style variations
- **Hexagonal Interface**: Beautiful breathing hexagons with soft, mystical colors

## 🚀 Features

### 🎵 Audio Processing
- **High-quality audio pipeline** using sox → ffmpeg processing chain
- **Lunar-influenced parameters** that change with moon phases and time
- **Batch processing** with drag-and-drop support (collision-safe naming)
- **Wide input support**: MP3, WAV, M4A, AIFF, FLAC, OGG, and a dozen more
- **MP3 / WAV / FLAC output** with embedded artwork and metadata
- **A/B playback**: after processing, tap the hexagon to flip between the
  processed master (glowing) and the original (dimmed) at the same position

### 🌙 Mystical Influences
- **New Moon**: Dark, heavy processing (high overdrive, deep bass)
- **Full Moon**: Ethereal, bright processing (low overdrive, enhanced treble)
- **Waxing/Waning**: Graduated processing between extremes
- **Time of Day**: Night enhances darkness, morning brightens, evening mellows

### 🎭 Name Generation
A chaotic naming engine built on large word banks and 15+ patterns:
- **Compound**: `Shadow_Circuit_entropy`, `Basement_Raccoon_v2`
- **Lunar**: `waning_gibbous_monolith`, `Radiant_frost`
- **Time-based**: `Twilight_vortex`, `Witching_static`
- **Styled**: `△_RITUAL_△`, `Vapor_nebula`
- Mutations sprinkle in power numbers, version markers, and geometric symbols;
  everything is sanitized filename-safe and collision-proofed per batch

### 🎨 Visual Design
- **Hexagonal interface** with CSS clip-path polygons
- **Apple system colors** for soft, mystical appearance
- **Vignette and grain effects** for vintage aesthetic
- **Real-time progress tracking** with mystical feedback
- **Smooth animations** with SwiftUI-like easing curves

## 💾 Buy

The signed, notarized build is sold at **https://hexbloop.app** (A$19 / ~US$13, one-time,
Apple Silicon, macOS 15+). Release notes and checksums live on the
[GitHub release](https://github.com/pibulus/hexbloop/releases).

## 🛠️ Installation

### Prerequisites
- **Node.js** (v16 or higher)
- **ffmpeg** and **sox** for local development only. Packaged releases bundle
  native `arm64` `ffmpeg`/`ffprobe`; `sox` is optional and only adds the full
  lunar tape chain on top of the FFmpeg fallback.

### macOS Setup
```bash
# Local development convenience; not needed for the packaged app
brew install sox ffmpeg

# Clone and setup project
git clone <repository-url>
cd hexbloop-electron
npm install
```

### Dependencies Check
The app checks for `sox`, `ffmpeg`, and `ffprobe` on startup.

Current release note:

- Packaged releases are self-contained: the app ships `arm64` `ffmpeg` and
  `ffprobe` under `vendor/mac` and never needs Rosetta 2 or Homebrew.
- `npm run vendor:setup` gates those binaries on architecture, macOS floor,
  linkage and recorded provenance before packaging.

## 🎮 Usage

### Starting the Application
```bash
npm start
```

### Processing Audio Files

1. **Drag & Drop**: Simply drag audio files onto the hexagonal interface
2. **File Selector**: Click the hexagon to open a file selection dialog
3. **Batch Processing**: Drop multiple files for batch processing with progress tracking
4. **Output**: Processed files are saved to `~/Documents/HexbloopOutput/`

### Processing Feedback
- **Spinning Pentagram**: Indicates active processing
- **Breathing Glow**: Mystical processing energy
- **Progress Text**: Shows current file being processed
- **Folder Opening**: Automatically opens output folder when complete

## 🔧 Technical Architecture

### Core Components
- **main.js**: Electron main process with IPC orchestration
- **app.js**: Renderer process with mystical UI logic
- **preload.js**: Secure IPC bridge
- **src/audio-processor.js**: Lunar-influenced audio processing pipeline
- **src/lunar-processor.js**: Moon phase and time calculations
- **src/name-generator.js**: Style-based mystical name generation

### Audio Processing Pipeline
1. **Input Validation**: File existence and format checking
2. **Lunar Calculation**: Current moon phase and time influence
3. **Sox Processing**: Initial audio transformation with lunar parameters
4. **FFmpeg Mastering**: Final mastering with EQ and compression
5. **Output Generation**: MP3 file creation with mystical naming and embedded artwork

### Security Configuration
- **webSecurity: true**: Renderer stays on standard file loading rules
- **contextIsolation: true**: Maintains process separation
- **nodeIntegration: false**: Prevents direct Node.js access in renderer

## 🌙 Lunar Processing Details

### Moon Phase Calculations
The app calculates the current moon phase using astronomical algorithms:
- **Reference Date**: January 6, 2000 (known new moon)
- **Lunar Cycle**: 29.53 days average
- **Phase Precision**: Calculated to determine exact influence

### Processing Parameters by Phase (tape-cassette calibrated)
- **New Moon (Dark)**: Overdrive 2.8, Bass +2.2, Treble -0.8 — thick tape saturation
- **Waxing Crescent (Building)**: Overdrive 2.0, Bass +1.5, Treble 0.0
- **First Quarter (Balanced)**: Overdrive 2.3, Bass +1.5, Treble +0.5
- **Waxing Gibbous (Growing)**: Overdrive 1.7, Bass +1.0, Treble +0.8
- **Full Moon (Ethereal)**: Overdrive 1.2, Bass +0.5, Treble +1.5 — light touch
- **Waning Phases**: Gradual return to darkness
- **Time of day** multiplies the moon base: deep night darkens, morning brightens

## 🎨 Visual Effects

### Hexagonal Design
- **Outer Hexagon**: Purple to pink gradient with scaling animation
- **Middle Hexagon**: Reversed gradient with blue glow
- **Inner Hexagon**: Yellow to orange gradient with fastest animation
- **Central Pentagram**: White with purple text-shadow, spins during processing

### Animation Easing
- **Cubic Bezier**: `cubic-bezier(0.4, 0.0, 0.6, 1.0)` for SwiftUI-like motion
- **Staggered Timing**: Each hexagon animates with different delays
- **GPU Acceleration**: All animations use `transform` for optimal performance

### Grain and Vignette
- **Multi-layer Grain**: Fine texture with subtle color noise
- **Radial Vignette**: Darkens edges for mystical focus
- **Blend Modes**: Overlay mode for authentic film grain effect

## 🚀 Development

### Project Structure
```
hexbloop/
├── main.js                  # Main Electron process (IPC, batch orchestration)
├── preload.js               # Secure IPC bridge
├── src/
│   ├── audio-processor.js       # Sox + FFmpeg pipeline
│   ├── audio-analyzer.js        # Audio features for artwork
│   ├── lunar-processor.js       # Moon phase calculations
│   ├── name-generator.js        # Chaotic mystical naming
│   ├── metadata-embedder.js     # Tags + cover art (MP3/WAV/FLAC)
│   ├── artwork-generator-vibrant-refined.js  # 8-style procedural art
│   ├── binary-resolver.js       # Bundled/system ffmpeg + sox discovery
│   ├── batch/                   # Batch naming engine
│   ├── menu/                    # Native menu + preferences manager/window
│   ├── shared/                  # Settings schema, constants
│   └── renderer/                # Hexagon UI + preferences UI
└── test/                    # Pipeline, naming, artwork, hardening tests
```

### Building for Distribution
```bash
npm run build
```

### Development Mode
```bash
npm run dev
```

## 🎯 Migration from Swift

This Electron version provides identical functionality to the original Swift macOS app while offering several advantages:

### Benefits
- **No Sandboxing**: Full file system access without Apple restrictions
- **Standalone Distribution**: No Mac App Store requirements
- **Cross-Platform Potential**: Can be adapted for Windows/Linux
- **Enhanced Features**: Additional lunar influences and name styles
- **Modern Web Technologies**: Easier to maintain and extend

### Feature Parity
- ✅ Audio Processing: Complete sox/ffmpeg pipeline
- ✅ Moon Phase Influence: Full lunar cycle calculations
- ✅ Mystical Names: Enhanced with style variations
- ✅ Hexagonal UI: Pixel-perfect recreation with CSS
- ✅ Batch Processing: Drag-drop with progress tracking
- ✅ Visual Effects: Grain, vignette, and animations
- ✅ File Management: Improved output organization

## 🌟 Examples

### Sample Generated Names
```
🌙 Lunar: waning_gibbous_monolith, Radiant_frost, void_of_the_abyss
⚡ Compound: Shadow_Circuit_entropy, Basement_Raccoon_v2, Cyber_Wolf_beyond_steel
🕐 Time-based: Twilight_vortex, Witching_static, Meridian_thunder
🔮 Styled: △_RITUAL_△, Vapor_nebula, ▽_PHANTOM_▽
```

### Lunar Influence Examples
```
🌑 New Moon + Deep Night: darkest, thickest tape saturation
🌕 Full Moon + Morning: brightest, lightest touch
🌓 First Quarter + Evening: balanced glue with warm evening tilt
```

## 🛡️ Security Notes

- **Sandboxed renderer**: `webSecurity: true`, `contextIsolation: true`,
  `nodeIntegration: false` — drag-drop uses `webUtils.getPathForFile()`
- **IPC Validation**: file paths and settings are validated in the main process
- **No shell interpolation**: external binaries are spawned with argument
  arrays, so hostile filenames can't inject commands

## 📝 License

ISC — see `package.json`.

## 🙏 Credits

- **Original Concept**: Hexbloop Swift macOS application
- **Electron Implementation**: Migration preserving all mystical functionality
- **Audio Processing**: Based on "bloop it" Automator script parameters
- **Lunar Calculations**: Astronomical algorithms for moon phase precision
- **Visual Design**: Inspired by SwiftUI's natural motion and Apple's design system

## 🔮 Philosophy

> "In the intersection of technology and mysticism, we find the tools to transform not just audio, but experience itself. Each file processed carries the signature of cosmic forces, each name generated reflects the eternal dance of time and space."

---

**Transform your audio with the power of lunar influences.** 🌙✨

---

*Generated with love for the mystical arts of audio processing.*
