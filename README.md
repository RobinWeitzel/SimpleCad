# SimpleCad

A simple browser-based 3D modeller for quickly visualizing ideas and mockups —
built from ready-made shapes, no drawing. Runs on GitHub Pages (no backend),
works with mouse and with a tablet + pen.

Status: M0 (project setup, empty viewport). See [docs/plan.md](docs/plan.md)
for features, architecture and milestones.

## Controls (so far)

| | Mouse | Touch |
|---|---|---|
| Orbit | right drag | 1 finger |
| Pan | middle drag | 2 fingers |
| Zoom | wheel | pinch |

Top bar: Top / Front / Right / 3D views, Fit.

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
