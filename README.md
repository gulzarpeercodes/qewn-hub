# Voxelcraft

A tiny Minecraft-like voxel game that runs entirely in the browser — no build step, no image assets.

![world](https://img.shields.io/badge/world-96%C3%9796%C3%9748%20blocks-8fd06a) ![deps](https://img.shields.io/badge/dependencies-Three.js%20r128-blue)

## Play

Open `index.html` in a desktop browser (internet needed once for the Three.js CDN), or serve it locally:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

Click to lock the mouse and start playing.

## Controls

| Input | Action |
|---|---|
| Mouse | Look around |
| W A S D | Move |
| Space | Jump / swim / fly up |
| Ctrl | Sprint |
| F | Toggle fly (Shift = fly down) |
| Left click | Break block |
| Right click | Place block |
| Middle click | Pick block |
| 1–7 / mouse wheel | Choose block |
| Esc | Pause |

## Features

- Procedural terrain: hills, mountains, lakes, beaches, trees (seeded value-noise fBm)
- 7 placeable blocks: grass, dirt, stone, sand, wood, leaves, planks
- First-person physics: gravity, jumping, collision, swimming, creative fly mode
- Chunked meshing with hidden-face culling, per-vertex ambient occlusion, baked face shading
- Procedurally painted 16×16 pixel texture atlas (no image assets)
- Water with transparency and an underwater screen tint
- Drifting clouds, distance fog, block-outline highlight
- Your edits persist in `localStorage`; "Reset world" restores the original terrain

## Tech

Vanilla JS on Three.js r128. World is a `96×96×48` `Uint8Array`, split into 16×16 chunks that are remeshed on edit. Block targeting uses a voxel DDA raycast; player movement is an AABB-vs-voxel collision solver with sub-stepping.
