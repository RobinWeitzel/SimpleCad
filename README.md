# SimpleCad

A simple browser-based 3D modeller for quickly visualizing ideas and mockups —
built from ready-made shapes, no drawing. Runs on GitHub Pages (no backend),
works with mouse and with a tablet + pen.

Status: v1 complete (M0–M5). See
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
| Group | select several, then **Group**; **Ungroup** gives the parts back | tap |
| Edit a group's parts | double-tap the group (or **Edit parts**); **Done** to leave | double-tap |
| Measure | **Measure**, then tap two points (snaps to corners and centres) | tap |
| Array | select, then **Array**: a line (count, spacing, X/Y/Z) or a circle (count, angle, centre, turn copies), previewed live; **Done** keeps the copies | tap |
| Section | **Section**: cut across X, Y or Z, slide or type where, ⇄ keeps the other side; view only, exports are whole | tap |
| Object list | **Objects**: tap a row to select, double-tap a group to edit it; eye hides, lock stops moving, editing and deleting | tap |
| No snapping for a moment | hold Alt, or the pen's side button | rest a finger on the screen while using the pen |
| Orbit | right drag | 1 finger |
| Pan | middle drag | 2 fingers |
| Zoom | wheel | pinch |
| Undo / redo | Ctrl+Z / Ctrl+Y, top bar | 2-finger tap / 3-finger tap |

While the pen touches the screen, a resting palm never moves the camera.

Shapes: box (with optional rounded corners, also for rounded plates),
cylinder, sphere, tube, cone, wedge, polygon prism, ring, slot, L/U/T
profiles, and screw holes (metric clearance hole with a counterbore for a
socket head, by M size, M2–M12; placed on a face, it sinks into it).

Keys: B box, C cylinder, S sphere, D duplicate, Del delete, H hole/solid,
G group, Shift+G ungroup, Enter edit group, M measure, arrows nudge
as seen on screen (Shift ×10, PageUp/PageDown up/down), Esc cancel / deselect / leave group,
Ctrl+A select all, F fit (the selection, or everything), 1/2/3/0
top/front/right/3D.

The top bar also switches between perspective and orthographic views.

**Shell** in the panel hollows a box, cylinder, cone, polygon or slot (open
at the top or closed) and a sphere or ring (closed) to a wall thickness; 0
makes it solid again.

The magnet button sets the snap step (1 / 5 / 10 mm / off); the eye shows or
hides holes. The panel on the right has solid/hole, size, position,
rotation, drop to floor, "Turn 90°", mirror, colours, and — with several objects
selected — align (to the first one selected).

Holes cut the solids they overlap within the same group (the whole scene is
the top-level group). Group objects to keep a hole from cutting something
else.


## Scenes, files and export (Menu)

- **Scenes** — several scenes are kept in the browser. The open one's name
  is in the top bar: tap it (or **Menu › Scenes…**) to open, rename, copy
  or delete scenes. **New scene** starts an empty one; the open one stays
  in the list. Work is saved automatically.
- **Open file / Save file** — projects are `.simplecad.json` files, named
  after the scene. Opening a file (or dropping one onto the window) adds it
  as a new scene. Ctrl+S / Ctrl+O also work.
- **Import STL** — a bought part or a model from elsewhere becomes an
  object you can move, resize, mirror and cut (drop an `.stl` onto the
  window too). It must be a closed solid; up to 200,000 triangles. It is
  saved with the scene and in project files.
- **3MF** — for slicers: one object per part, with colours.
- **STL** — everything merged into one mesh.
- **Image (PNG)** — the current view at 2× resolution, without grid or
  holes.

Exports contain the selected objects, or everything if nothing is selected.
Holes are applied, never exported themselves; hidden objects are left out;
a section view only affects the view.

## Install on a tablet

Open the site in Chrome and choose **Add to home screen / Install app**. It
then opens full-screen and works offline.

## Development

```bash
npm install
npm run dev      # dev server, also on your LAN (open it on the tablet)
npm test         # unit tests
npm run lint     # Biome: lint + formatting check (npm run format fixes formatting)
npm run e2e      # end-to-end tests in Chromium (desktop + tablet profile);
                 # first time: npx playwright install chromium
npm run build    # typecheck + production build into dist/
```

Pushes to `main` are built and deployed to GitHub Pages by
`.github/workflows/ci.yml` (enable Pages with source "GitHub Actions" in the
repository settings once).
