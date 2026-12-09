# SimpleCad

A simple browser-based 3D modeller for quickly visualizing ideas and mockups —
built from ready-made shapes, no drawing. Runs on GitHub Pages (no backend),
works with mouse and with a tablet + pen.

Status: M1 (place, select, move, undo, autosave). See
[docs/plan.md](docs/plan.md) for features, architecture and milestones.

## Controls (so far)

| | Pen / mouse | Touch |
|---|---|---|
| Add a shape | tap a shape on the left, then tap the floor — or drag it onto the floor | same, with a finger |
| Select | tap an object (Shift/Ctrl+click adds) | tap |
| Move | drag a selected object (snaps to 5 mm) | — |
| Orbit | right drag | 1 finger |
| Pan | middle drag | 2 fingers |
| Zoom | wheel | pinch |
| Undo / redo | Ctrl+Z / Ctrl+Y, top bar | 2-finger tap / 3-finger tap |

While the pen touches the screen, a resting palm never moves the camera.

Keys: B box, C cylinder, S sphere, D duplicate, Del delete, Esc cancel /
deselect, Ctrl+A select all, F fit, 1/2/3/0 top/front/right/3D.

Your work is saved in the browser automatically.

## Development

```bash
npm install
npm run dev      # dev server, also on your LAN (open it on the tablet)
npm test         # unit tests
npm run build    # typecheck + production build into dist/
```

Pushes to `main` are built and deployed to GitHub Pages by
`.github/workflows/ci.yml` (enable Pages with source "GitHub Actions" in the
repository settings once).
