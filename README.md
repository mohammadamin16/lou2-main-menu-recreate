# Stillwater

An unofficial Three.js recreation of the fogbound skiff from *The Last of Us Part II* title screen. The boat rocks at its mooring until you cast off and drive into the fog.

[Play in your browser](https://stillwater-tlou-ii-menu.balmyoatmeal5.chatgpt.site/)

## Demo

[![The opening scene, then boat gameplay from chase and onboard views](docs/media/stillwater-preview.webp)][demo]

[Watch the 1080p60 demo with stereo audio][demo] · [Download the MP4](docs/media/stillwater-demo.mp4?raw=true)

[demo]: https://cdn.jsdelivr.net/gh/mohammadamin16/lou2-main-menu-recreate@ebc396910e02e7a6a3877ca9c95671405ad39f89/docs/media/stillwater-demo.mp4

## Controls

| Input | Action |
| --- | --- |
| Click or Enter | Start the soundscape |
| Hold W | Cast off and accelerate |
| S | Brake and reverse |
| A / D | Steer |
| C | Switch between chase and onboard views |
| Drag or scroll | Orbit or zoom the camera |
| Escape | Return to the mooring |

## Run locally

Use Node.js 22.12 or later and a browser with WebGL 2.

```sh
npm ci
npm run dev
```

Run `npm run build` to build the static site into `dist/`.
