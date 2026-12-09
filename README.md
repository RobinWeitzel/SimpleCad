# SimpleCad

A simple browser-based 3D modeller for quickly visualizing ideas and mockups —
built from ready-made shapes, no drawing. Runs on GitHub Pages (no backend),
works with mouse and with a tablet + pen.

Status: M6 (arrays, profile shapes and screw holes, parts list). See
[docs/plan.md](docs/plan.md) for features, architecture and milestones.

## Controls (so far)

| | Pen / mouse | Touch |
|---|---|---|
| Add a shape | tap a shape on the left, then tap the floor or a face — or drag it there | same, with a finger |
| Select | tap an object; Shift/Ctrl+click or **Select more** adds; drag on empty space to box-select | tap |
| Move | drag a selected object; it rests on the floor or the top of what's under it | — |
| Resize | drag a white dot (that side moves, the other stays) | drag |
| Lift / spin | drag the blue arrow / the blue turn handle | drag |
| Exact values | tap a dot, a dimension label or a field in the panel → keypad (accepts `20+5`) | tap |
| Make a hole | select, then **Hole** — it cuts the solids it overlaps right away | tap |
| Array | select, then **Array**; set count and spacing (or circle), **Apply** | tap |
| Group | select several, then **Group**; **Ungroup** gives the parts back | tap |
| Edit a group's parts | double-tap the group (or **Edit parts**); **Done** to leave | double-tap |
| Measure | **Measure**, then tap two points (snaps to corners and centres) | tap |
| No snapping for a moment | hold Alt, or the pen's side button | rest a finger on the screen while using the pen |
| Orbit | right drag | 1 finger |
| Pan | middle drag | 2 fingers |
| Zoom | wheel | pinch |
| Undo / redo | Ctrl+Z / Ctrl+Y, top bar | 2-finger tap / 3-finger tap |

While the pen touches the screen, a resting palm never moves the camera.

Shapes: box (with optional rounded corners), cylinder, sphere, tube, cone,
wedge, polygon prism and ring; under **More**: slot, L-, U- and T-profile, and
a counterbored **screw hole** that is a hole from the start and sinks into
the face you drop it on.

**Array** (in the bar under a selection) makes copies in a row (spacing in
X/Y/Z) or in a circle (count, total angle, centre), previewed live.

**Parts** (top bar) lists the objects at the current level: tap to select,
double-tap to rename, eye to hide, lock to protect from moving, editing and
deleting; the arrow opens a group.

Keys: B box, C cylinder, S sphere, D duplicate, Del delete, H hole/solid,
G group, Shift+G ungroup, Enter edit group, M measure, arrows nudge
(Shift ×10, PageUp/PageDown up/down), Esc cancel / deselect / leave group,
Ctrl+A select all, F fit (the selection, or everything), 1/2/3/0
top/front/right/3D.

The top bar also switches between perspective and orthographic views.

The magnet button sets the snap step (1 / 5 / 10 mm / off); the eye shows or
hides holes. The panel on the right has solid/hole, size, position,
rotation, drop to floor, "Turn 90°", mirror, colours, and — with several objects
selected — align (to the first one selected).

Holes cut the solids they overlap within the same group (the whole scene is
the top-level group). Group objects to keep a hole from cutting something
else.

Your work is saved in the browser automatically.

## Files and export (Menu)

- **New scene / Open file / Save file** — projects are `.simplecad.json`
  files. Drop one onto the window to open it. Ctrl+S / Ctrl+O also work.
  New and Open can be undone.
- **3MF** — for slicers: one object per part, with colours.
- **STL** — everything merged into one mesh.
- **Image (PNG)** — the current view at 2× resolution, without grid or
  holes.

Exports contain the selected objects, or everything if nothing is selected.
Holes are applied, never exported themselves.

## Install on a tablet

Open the site in Chrome and choose **Add to home screen / Install app**. It
then opens full-screen and works offline.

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
