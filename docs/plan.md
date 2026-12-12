# SimpleCad — setup, features and architecture

Status: **v1 implemented (M0–M5).** Decisions in §10; changes made along the way are noted where they happened and in §11.

## 1. Goal

A small 3D modeller that runs entirely in the browser (GitHub Pages, no
backend) for **quickly visualizing ideas and mockups** of things that will
later be modelled properly in a real CAD tool and 3D printed.

- Works equally well with **mouse + keyboard** and with a **tablet + pen**
  (Samsung Tab, S Pen, Chrome), with fingers for the camera.
- **No drawing.** You build shapes by combining ready-made solids (box,
  cylinder, sphere, …), sizing them with handles or typed numbers, and cutting
  holes with "hole" shapes. This replaces the stroke-recognition and sketching
  approach of 3dsketcher.
- Dimensions are in mm and can be typed exactly, but precision is "good
  enough to judge an idea", not manufacturing grade.

### Non-goals

Sketches and constraints, fillets/chamfers on arbitrary edges, STEP export,
assemblies and joints, parametric history trees, tolerancing, multi-user or
cloud storage. If a feature needs a CAD kernel or a tutorial, it is out.

## 2. Mental model (what the user learns)

1. **The scene is a set of objects** standing on a grid floor (Z up, like
   slicers and most CAD tools).
2. **An object is a shape with a size, a position, a rotation and a colour.**
   Every object is either **solid** or a **hole**.
3. **A hole cuts the solids it overlaps inside the same group** (the whole
   scene is the top-level group). Holes are shown as translucent stripes while
   selected or hovered, invisible otherwise (toggle "Show holes").
4. **Grouping** several objects makes one object; ungrouping gives the parts
   back unchanged. Groups are how you keep a hole from cutting something else,
   and how you move/copy a finished part.

That is the whole model. No sketches, planes, features, or history tree.

Holes cut **immediately** within their group (decided, §10 A): what you see
is the result.

## 3. Features

### 3.1 v1 (MVP)

**Shapes** (each with a small set of named parameters):

| Shape | Parameters |
|---|---|
| Box | width, depth, height, corner radius (vertical edges) |
| Cylinder | diameter, height, sides (smooth by default) |
| Tube | outer Ø, wall thickness, height |
| Sphere | diameter |
| Cone | bottom Ø, top Ø, height |
| Wedge / ramp | width, depth, height |
| Polygon prism | sides, across-flats, height (hex nuts etc.) |
| Torus | ring Ø, tube Ø |

All shapes sit with their base on their local origin, so a new object lands
*on* the floor or face, not half inside it.

**Placing**: drag a shape from the library onto the floor or onto any face of
an existing object; it lands on that face, oriented to it (a cylinder dropped
on the side of a box sticks out sideways). Tap-then-tap works too (tap shape,
tap location) for pens that make drag-from-toolbar awkward.

**Selecting**: tap an object; tap empty space to clear; Shift/Ctrl+click or the
"multi" toggle on tablet to add; drag on empty space with the pen/left mouse
for a box selection. A tap inside a group selects the group; double-tap enters
it to edit a part (breadcrumb at top shows "Scene › Bracket", tap to leave).

**Moving**: drag the object itself. It **slides over the surface under the
pointer** (floor or other objects' faces) and snaps to the grid (1/5/10 mm,
selectable). A vertical arrow handle lifts it. Arrow keys nudge (Shift = ×10).

**Sizing**: handles on the selection box — side handles for width/depth, top
handle for height, corner handles for proportional sizing on Shift / with the
"lock ratio" toggle. Live dimension labels show while dragging.
**Tap any label or handle → keypad** to type an exact value (as in
3dsketcher). The properties panel shows every parameter as a number field too.

**Rotating**: a turn handle spins about the vertical, snapping to 15°; tap it
for a keypad. "Turn 90°" buttons about X/Y/Z tip objects over (about their
centre, staying on the floor); exact angles in the properties panel.
(Changed from three arc handles during M2: one handle is far less cluttered
on small objects and on a tablet.)

**Other actions** (context bar shown next to the selection): Duplicate
(places the copy offset, repeat continues the offset), Mirror X/Y/Z, Solid ⇄
Hole, Colour, Group/Ungroup, Delete, Drop to floor, Align (left/centre/right
per axis, relative to the first selected object).

**Measure**: tap two points (vertices, edge midpoints, face centres, or any
surface point) → distance and ΔX/ΔY/ΔZ.

**Camera**: orbit/pan/zoom (see §4), view buttons Top/Front/Right/Iso, Fit
all, Fit selection, perspective ⇄ orthographic.

**Undo/redo** for everything, unlimited within the session.

**Files**: autosave to the browser (IndexedDB); Save/Open a `.simplecad.json`
file; **export STL and 3MF** (whole scene, or selection) for slicers or for
importing into CAD as a reference body; **PNG** screenshot of the view.

**Installable/offline** (PWA), so it opens on the tablet like an app.

### 3.2 Later (only if v1 feels right)

- ~~Linear and circular array.~~ Done: copies are plain objects (no live link),
  previewed while set up, one undo step; circles are about a vertical axis.
- ~~"Profile" shapes defined by typed values instead of drawing: L/U/T-profile,
  slot, rounded rectangle plate, standard screw holes (M3/M4 clearance +
  counterbore as one hole shape).~~ Done: slot, L/U/T profiles (extruded
  along X), screw hole (M2–M12, ISO 273 clearance + DIN 974 counterbore,
  hangs from the face it is placed on and starts as a hole); a rounded
  plate is a box with a corner radius.
- ~~Shell (hollow out a solid with a wall thickness)~~ Done per shape: the
  cavity is the same shape shrunk by the wall (box, cylinder, cone
  (approximate taper), polygon, slot open or closed; sphere, ring closed).
  Not for groups, profiles or wedges.
- ~~Import STL as an object (e.g. to check fit with a bought part).~~ Done:
  binary/ASCII, welded, must be watertight (inside-out is fixed); stored once
  per document as base64 (`Doc.assets`, content-hashed ids, unused ones
  dropped on save); a `mesh` object sized by width/depth/height, mirrored
  with a flag since meshes aren't symmetric.
- Scene list panel (outliner) with show/hide/lock per object.
- ~~Multiple scenes/files in the browser storage with a simple file picker.~~
  Done: scenes under their own keys with names and thumbnails; New scene and
  Open file add scenes (nothing is replaced); the old single autosave
  becomes "Scene 1".
- ~~Section view (cut the scene with a plane to look inside).~~ Done: three.js
  clipping plane across X/Y/Z, back faces drawn flat so cuts look filled,
  picking and measuring ignore what is cut away; view (and PNG) only.

## 4. Input design

One rule set for all devices, borrowed from what worked in 3dsketcher:

| Action | Pen | Mouse | Touch |
|---|---|---|---|
| Select / drag / handles | pen | left button | — (fingers never edit) |
| Orbit | — | right drag | 1 finger |
| Pan | — | middle drag, or Shift+right | 2 fingers |
| Zoom | — | wheel (zoom to cursor) | pinch |
| Undo / redo | toolbar | Ctrl+Z / Ctrl+Y | 2-finger tap / 3-finger tap |
| Disable snapping | pen barrel button, or finger resting on screen | hold Alt | — |

- **Palm rejection**: while the pen is down or was used in the last ~350 ms,
  touches don't move the camera (reuse 3dsketcher's `InputRouter` idea).
- **No reliance on hover.** Hover highlighting is a bonus for mouse and S Pen
  hover; everything must work with tap and drag only.
- **Big targets**: handles ≥ 32 px hit area, toolbar buttons ≥ 44 px, a
  right-handed layout (library left, context bar near selection) with a
  setting to mirror it.
- **Keyboard shortcuts** for mouse users: B box, C cylinder, S sphere, H toggle
  hole, G group, Shift+G ungroup, D duplicate, M measure, Del delete, F fit,
  1/2/3/0 views, Esc cancel/deselect.

## 5. Architecture

### 5.1 Stack

| Concern | Choice | Why |
|---|---|---|
| Language / build | TypeScript + Vite | Same as 3dsketcher; fast, static output for Pages. |
| 3D rendering | three.js | Known from 3dsketcher, mature, handles picking and lines. |
| Geometry | **manifold-3d** (WASM) for *all* solids | One code path: primitives, booleans, export meshes. Robust booleans; fast enough on a tablet for mockup-sized scenes. |
| UI panels | **Preact + signals** (~5 kB) | The properties panel, keypad and menus are form-heavy; small reactive components beat hand-written DOM syncing. The 3D view stays imperative three.js. |
| Icons | lucide | As before. |
| Storage | IndexedDB (via `idb-keyval`) | Larger than localStorage, async. |
| Export | own STL writer; 3MF via `fflate` zip | Tiny, no heavy libs. |
| Tests | Vitest (pure logic) + Playwright (smoke/e2e) | Playwright is already available in the dev environment. |
| PWA | `vite-plugin-pwa` | Offline + install on tablet. |

Vite `base: './'` so the build works at any Pages path (the repo name's
capitalisation won't matter).

### 5.2 Data model

The document is plain JSON, immutable (every edit produces a new document).
Size lives in shape parameters, not in a scale factor, so typed dimensions stay
exact and a resized cylinder is still a cylinder of a known diameter.

```ts
type Vec3 = [number, number, number];

interface Doc {
  format: 'simplecad'; version: 1; units: 'mm';
  objects: Obj[];          // top level, in order
}
// Preferences (snap step, show holes) are stored separately, not in the doc.

type Obj = ShapeObj | GroupObj;

interface ObjBase {
  id: string;
  name?: string;
  pos: Vec3;               // mm
  rot: Vec3;               // degrees, XYZ order
  mode: 'solid' | 'hole';
  color: string;           // ignored for holes
  hidden?: boolean;
  locked?: boolean;
}

interface ShapeObj extends ObjBase {
  kind: 'box' | 'cylinder' | 'tube' | 'sphere' | 'cone' | 'wedge' | 'prism' | 'torus';
  params: Record<string, number>;   // validated by the shape catalog
}

interface GroupObj extends ObjBase {
  kind: 'group';
  children: Obj[];         // positions relative to the group
}
```

A **shape catalog** (`model/shapes.ts`) defines, per kind: parameter names,
labels, defaults, min/max, which handle drives which parameter, and a
`build(params) → Manifold` function. Adding a shape = adding one catalog entry.

**Undo/redo** = a stack of document snapshots (structural sharing keeps it
cheap). One gesture = one snapshot. No command classes.

### 5.3 Geometry evaluation

```
Doc ──► evaluate(group) ──► per top-level object: Mesh (+ edges)
          │
          ├─ shape: catalog.build(params).transform(pos, rot)     [cached by params]
          └─ group: union(solid children) − union(hole children)  [cached by content hash]
```

- Results are **cached per object by a hash of its content**, so moving one
  object only re-evaluates that object (and, if a hole overlaps others, the
  affected group). Top-level hole cutting only touches solids whose bounding
  box overlaps the hole.
- Runs on the main thread first. If large scenes stutter on the tablet, the
  evaluator moves to a Web Worker unchanged (it is pure: JSON in, mesh
  buffers out). While dragging, the dragged object is shown un-cut, and the
  boolean result is computed on release (or throttled), so dragging stays
  smooth.
- **Edges** for the clean CAD look: crease edges from the mesh (angle >
  ~30°), plus silhouette outlines via a cheap screen-space outline pass.

### 5.4 Module layout

```
src/
  model/      types, shape catalog, document ops (add/update/group/…),
              history — pure, unit-tested
  geom/       manifold loader, shape builders, evaluator + cache,
              bounding boxes, snapping math, transforms — pure, unit-tested
  view/       viewport (Z-up camera, controls), scene sync (doc → three
              meshes), grid, selection highlight, handles/gizmo, labels
  input/      pointer router (pen / mouse / touch, palm rejection, gestures),
              keyboard shortcuts
  tools/      small state machines: select+move, place, resize/rotate handle
              drags, measure — each gets pointer events, emits doc edits
  ui/         Preact components: toolbar, shape library, properties panel,
              context bar, keypad, menus, toasts
  io/         autosave, file save/open (+ migrations), STL/3MF/PNG export
  app.ts      wires it together; main.ts boots
tests/        vitest unit tests;  e2e/  Playwright smoke tests
```

Data flow is one-directional: **input → tool → doc edit → history → evaluator
→ view / UI**. Tools never touch three.js meshes directly; the view only
renders the doc plus transient "preview" state the tool provides.

### 5.5 What to take from 3dsketcher

Reuse as *ideas or adapted code*, not as a copy of the repo:

- `input/router.ts`: pen vs. touch routing, palm rejection, multi-finger
  undo/redo taps.
- `view/viewport.ts`: renderer/camera/controls setup, view presets, camera
  animation (switch to Z-up).
- Keypad UI and its "tap a value to type it" habit.
- Manifold lazy loading and mesh → three geometry conversion from
  `geom/solid.ts`; face picking from `geom/faces.ts` for "drop onto face".
- GitHub Actions Pages workflow.

Leave behind: stroke recognition, sketch entities, snapping engine for 2D
curves, work-plane tool, regions, DXF.

## 6. Project setup

- `main` = deployed; feature branches + PRs.
- GitHub Actions: on PR → typecheck, lint, unit tests, build; on push to
  `main` → same + deploy to GitHub Pages.
- Biome for lint and formatting (ESLint's TypeScript parser doesn't support
  TypeScript 7), `strict` TypeScript. Playwright e2e tests run in CI.
- `npm run dev` serves on the LAN (`--host`) so it can be tried on the tablet
  directly from a dev machine.
- README: what it is, link to the live site, controls cheat-sheet.

## 7. Milestones

Each milestone ends with something usable on the live site.

| # | Content | Done when |
|---|---|---|
| M0 | Repo setup: Vite/TS, lint, tests, CI, Pages deploy of an empty viewport | Live URL shows a grid you can orbit on mouse and tablet |
| M1 | Box/cylinder/sphere, place on floor, select, drag-move with grid snap, delete, undo/redo, autosave | You can block out a simple object and it survives a reload |
| M2 | Resize/lift/rotate handles, live labels, keypad, properties panel, place on faces, duplicate, colours, snap setting | Objects can be sized exactly and stacked on each other |
| M3 | Holes, groups (enter/leave), boolean evaluation with cache, align, mirror (moved from M2: it only matters once groups or asymmetric shapes exist) | A box with a hole in it, grouped and moved as one |
| M4 | Save/open file, STL + 3MF export, PNG, PWA install | A model goes from tablet to slicer |
| M5 | Remaining shapes (tube, cone, wedge, prism, torus, box radius), measure, multi-select polish, tablet tuning pass | v1 feature list complete |

## 8. Testing

- Unit: shape catalog (defaults within limits, builders produce valid
  manifolds), document ops (group/ungroup round-trips, hole semantics),
  evaluator (box − cylinder volume ≈ expected), snapping math, file migrations.
- E2E (Playwright, headless Chromium): place a box, resize via keypad, add a
  hole, group, export STL and check the file parses. Also run once with a
  touch/tablet device profile.
- Manual tablet checklist per milestone (pen drag, finger orbit, palm
  rejection, keypad usability).

## 9. Risks

| Risk | Mitigation |
|---|---|
| Boolean evaluation too slow on the tablet | Cache per object; skip cuts while dragging; Worker; limit default circle segments (e.g. 48). |
| Manifold WASM size / load time | ~0.5 MB, cached by the PWA after first visit; show a loading state. |
| Drag-onto-face feels jumpy | Hysteresis when crossing between faces; Alt/barrel to lock to the current plane. |
| Chrome on Samsung reports S Pen oddly (button, hover) | Design for tap/drag only; barrel button is optional; test early in M0. |
| Scope creep back into "real CAD" | Non-goals list (§1); every new feature must work without explanation. |

## 10. Decisions

| # | Question | Decision |
|---|---|---|
| A | Hole behaviour | Holes cut right away, within their group. |
| B | UI framework | Preact (+ signals) for the panels. |
| C | Export | STL + 3MF is enough. |
| D | Text shape | Not needed (not in v1, not planned). |
| E | Layout | Right-handed default with a mirror option. |

## 11. Notes from building v1

- Rotation uses one turn handle plus "Turn 90°" buttons instead of three
  arc handles (M2); mirror moved to M3.
- A quick one-finger tap acts like a pen tap (select, place); fingers still
  never drag objects.
- Groups can be moved, lifted, turned and mirrored but not resized with
  handles (that would mean scaling every part).
- Position and rotation fields are folded away in the panel by default to
  keep it short on a portrait tablet.
- The measure tool snaps on screen to vertices and to each object's base,
  middle and top centre; on the floor it snaps to the grid.
- Booleans run on the main thread. While dragging, an object whose cut
  changed keeps its previous cut and is re-cut at most every 100 ms
  (`LIVE_CUT_MS`), and at once on release: six holes over a rounded plate
  went from ~33 ms to ~0.1 ms per drag step (desktop). A Web Worker is
  still the next step if the 100 ms re-cuts stutter on tablets. The mesh
  cache is bounded by size (64 MB) as well as count.
- Dragging only holes keeps their height (they usually reach into what
  they cut); solids still rest on whatever is below.
- Handles that point (nearly) at the camera are hidden — e.g. height and
  lift in the top view, where they covered the object's middle.
- In front/side views (looking within ~15° of level, or when nothing is
  behind the object), dragging slides the object sideways in a plane facing
  the camera and rests it on the highest top below; placing on empty space
  uses the floor below the pointer at the depth of the view's centre.
- Opened and autosaved documents are checked and repaired on load
  (`model/validate.ts`); unreadable objects are left out with a message, and
  an object that still fails to build is skipped, never the whole scene.
- Snap step and "show holes" are preferences, not part of the document:
  stored on their own in the browser, not saved in files, not undone.
  Documents from before still open; an old autosave's settings are
  adopted once.
- The lift handle's readout and keypad give the height of the object's
  bottom (what "on the floor" means), not of its base centre.
- Resizing a cone by its width scales both diameters; a ring's height is
  its real thickness (clamped to half the diameter).
- Palm landing just before the pen: when the pen touches down, touches that
  were moving the camera are dropped as palms, and a camera move they
  started under 0.4 s earlier is undone. Palms don't count as a resting
  finger (snap off).
- Hidden objects neither show nor cut, at any level: a part hidden while
  editing a group stays hidden (and out of exports) once the group is
  closed, and Fit ignores hidden objects.
- File versions: `model/validate.ts` has `FORMAT_VERSION` and
  `MIGRATIONS` (one step per version), applied when a file or autosave is
  read. Files from a newer version are refused with a message, and an
  autosave written by a newer version is never overwritten by an older
  (cached) copy of the app.
