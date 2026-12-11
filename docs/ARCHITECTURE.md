# Architecture

The app is a Vite-bundled set of plain ES modules on top of Three.js. Everything is in metres, kilograms and seconds; the world origin is the planet centre.

## Layout

```
index.html            page shell (a canvas inside #simContainer)
src/main.js           bootstrap: reads URL parameters, creates App, exposes window.tetheredRing
src/app/              App (scene construction, per-frame loop, actions), RingAssembly, exports,
                      the Y-key launch trial sweep and F-key illustration settings
src/params/           parameterDefinitions.js (every tunable parameter, as data) and ParameterStore
src/ui/               ParameterGui (lil-gui panel generated from the parameter definitions); ShotSidebar and
                      Timeline (the shot and video panel)
src/presets/          presets.js (registry) and one file per larger preset
src/core/             SimClock (simulated time), ReferenceFrame (wedge-partitioned curves)
src/scene/            renderer, lighting, SkyPass (stars and Moon), overlays (logo, XYChart), backgrounds
src/planet/           Planet (public API) on CubedSpherePlanetRenderer (quadtree LOD terrain streaming)
src/ring/             tethered ring structure, tethers, markers, ring segments
src/transit/          transit vehicles, elevators, terminuses, habitats, solar arrays
src/launcher/         mass-driver launcher, trajectory and rocket simulation, launcher models
src/physics/          geodesy, planet specifications, atmosphere models
src/curves/           SuperCurve family (curves with arc-length and time parameterisations)
src/camera/           CameraController, ObjectTracker, modified OrbitControls, Google Earth playback
src/input/            keyboard shortcuts (one declarative table), VR controllers
src/shots/            shot file format, camera path, time warp, camera anchors, path overlay, ShotController
src/capture/          VideoRecorder (WebCodecs via mediabunny)
src/shaders/          GLSL, imported with Vite's ?raw
src/utils/            math helpers; tram.js is a compatibility barrel re-exporting the split modules
src/data/             JSON data (camera presets, mountain list, sample Google Earth project)
assets/               planet terrain tiles (Git LFS)
textures/, models/    runtime imagery and 3D models (textures/ is downloaded by npm run setup)
tools/                offline Python pipeline that bakes assets/ (see tools/build_planet2_assets.ps1)
scripts/              setup, texture sync and headless smoke test (Node)
tests/                node --test unit tests and standalone test pages
```

## Startup

`App.init()` builds the scene in a fixed order:

1. **Parameters.** `ParameterStore` is created from `createParameterDefinitions()`, then the preset (`?preset=` or the default) runs. A preset edits parameter values and fills `nonGUIParams`, which hold construction-time options such as camera placement, terrain asset sets, lighting and shadows.
2. **Renderer and base scene.** The renderer uses a logarithmic depth buffer. The scene contains `planetCoordSys`, which holds everything fixed to the planet, plus the camera group, lighting, the sky pass and the overlays.
3. **Planet.** `Planet` streams `assets/<name>/` tile sets. The defaults come from the planet's name: the global set (`earth`, `moon`). A preset adds regional high-resolution bakes as overlays with `planetSetup` (`src/presets/planetSetup.js`), which also sets the larger streaming budgets they need and the areas to load first. A listed bake that is not on the machine, or is still a Git LFS pointer, is skipped and the tiles below it are used, so presets list every bake for their area, made or not. Imagery credits are shown for the tile sets that loaded. See `docs/ASSETS.md` for the bakes, how to make one (`tools/adaptive_lod.py`, `EARTH_REGIONS`), and how assets get into LFS.
4. **Ring.** `RingAssembly` builds one `tetheredRingSystem` per ring spec, plus its tethers and markers.
5. **Transit system and launcher.** Both are built against the primary ring's curve.
6. **Camera.** `CameraController` places the camera from the preset options.
7. **GUI, shots and input.**

## Parameters

`ParameterStore` keeps exactly one copy of each value, so nothing needs synchronising by hand:

- `store.definitions[name]` is `{ value, units, min, max, folder, onChange, ... }`. Presets edit these before the GUI is built.
- `store.values` is the object the GUI binds to. Its properties are accessors onto `definitions[name].value`.
- `store.derived` is what every subsystem reads (historically `dParamWithUnits`). `derive()` refreshes it: it copies `autoMap` values, converts the ring latitude to radians, interpolates the ring eccentricity and selects the material properties for the chosen fibre and conductor.

When a control changes, `ParameterGui` calls `derive()` and then the App handler named by the parameter's `onChange`:

| Handler | What it does |
|---|---|
| `adjustRingDesign` | Rebuilds the ring, then updates the transit system and launcher |
| `updateTransitsystem` | Updates the transit system only |
| `updateLauncher` | Updates the launcher only |
| Visibility and material handlers | Change one thing in place |

To add a parameter:

1. Add one line to `parameterDefinitions.js`.
2. Read it in the subsystem as `dParamWithUnits.name.value`.
3. Pick (or add) an `onChange` handler in `App.parameterHandlers()`.

Engineering details records and prints `adaptiveNutMassPerMeter` in kg/m: `launcherAdaptiveNutMass` divided by the derived `adaptiveNutBodyLength`. Automatic contact sizing therefore uses the effective nut length, not the manually configured length.
The [grappler engineering estimate](GRAPPLER_ENGINEERING.md) adds separate sampled drive/brake X-Z loads and guided-arm mass estimates, ignoring forward/backward force and without changing configured nut mass. `?preset=grapplerSubsystem` opens an isolated twin-screw view instead of the planetary scene.

## Spaceport capture sled

`launcher/SpaceportCaptureSled.js` reuses the launch sled's rail-wrapping body,
rotated upside down beneath the station. A guide rail and its mounts follow the
station arc. The cradle shares the vehicle's display scaling and hull pivot;
the station's display lift leaves room for the inverted body and mounts.

The Spaceport preset enables `spaceportFitCaptureToTrack`. Both acceleration
magnitudes are solved together to use the whole track while keeping the same
force in each phase: `a_empty / a_coupled = (arrival spacecraft mass + sled mass) / sled mass`.
For available travel `D` and speed deficit `dv`, `a_coupled = dv^2 * (1 + 1/ratio) / (2D)`.
Arrival mass includes remaining propellant after drag compensation.

The actual inverted sled mesh supplies front/rear bounds, including display
exaggeration, its offset about the hull pivot, curved-track projection and heading
yaw. Those bounds reserve space at each end; both motion distances exactly fill
the remaining travel. This explicit fit mode intentionally lets display bounds
set capture timing. Engineering and trajectory sizing elsewhere still ignore
visual exaggeration. Disabling it enables the manual capture-acceleration input.
The station remains infinitely massive and on its prescribed circular orbit.
With the default 110 km station and the approximately 15.75 km displayed sled,
the fitted travel is 94.248 km. At current arrival masses the empty/coupled
accelerations are 81.884 / 5.6727 m/s2, with durations 12.212 / 176.283 seconds.
The ratio stays 14.4347:1 and the force is the same 163.768 kN in both phases.
Whole-mesh browser checks leave approximately 1.18 m at the leading end initially
and 0.98 m at the trailing end at completion; the reserves include curved-track
and heading effects. Both phases, replay, and later orbits stay within the rail.
The timeline includes the start of sled speed matching. During capture and subsequent
orbits the sled follows the same analytic mission state as the vehicle. Coupling state
and position are derived from simulation time, so arbitrary seeking and rewind
work without attachment history. The vehicle's physical trajectory is preserved.

Validation: `tests/launcher/spaceportCaptureSled.test.mjs` covers scale-dependent
cradle alignment and continuous capture. `tests/browser/spaceportCaptureSled.steps.mjs`
checks alignment against the actual rendered hull, capture completion, rewind,
and two-hour persistence in the Spaceport preset.

## Simulated time and determinism

`SimClock` is the only source of time.

- **Interactive viewing:** the shot playhead (`ShotController.tick`) decides it. Each frame the playhead moves by the real frame time (clamped so a backgrounded tab does not jump) times the playback rate, which may be negative (rewinding) or 0 (paused); the shot's time warp turns the playhead's video time into simulated time. Scrubbing and jumping set it directly. Everything animated must therefore cope with time going backwards or jumping.
- **Recording:** frame `i` is at video time `i/fps`, so simulated time is fixed for every frame.

Every animated system receives the simulation time in `animate(time, ...)`. Its state must be a pure function of the parameters and that time: no wall-clock time, no `Math.random()`, nothing that depends on how many frames were rendered. Anything that cannot be computed from time alone is exposed through `getAnimationState()` / `setAnimationState()` and stored in shot files. The star field uses a seeded random generator for the same reason.

## Per frame

`App.frame()` runs `shots.tick()` (which moves the clock), then `step(dt)`, then `render()`.

`step` does the following, in order:

1. `shots.beforeStep()`: when the shot camera drives the view, it is placed first, so the objects near it get their models in this frame
2. Ring raise/lower animation (parameter changes)
3. The Y-key launch trial sweep (when active)
4. `launchSystem.animate()` and `transitSystem.animate()`
5. `CameraController.update()`: tracking, tweens, zoom/climb and follow modes, then orbit controls and clipping planes
6. `planet.update(camera)`: level-of-detail selection and tile streaming
7. The shadow frustum follows the camera target

Free-camera zoom and retargeting use wall-clock time, independently of playback speed and the shot's time warp, in both control schemes. Live takes instead supply their fixed simulated step (zero while settling the same frame), preserving repeatable camera motion. Classic tracking transitions continuously interpolate toward the tracked object's current world position, not a fixed predicted position; a new target or release cancels the previous transition.

`render` draws four layers, clearing the depth buffer between them:

1. The sky pass: stars and the Moon, drawn with their own camera so the main camera's far plane can stay fitted to the planet
2. Any background image or Google Earth frame
3. The main scene, then the launch vehicles' glow and the clouds over it (the glow before the clouds with the camera below the clouds' tops, after them from above; see below)
4. The highlights, if any are on (see below)
5. The screen-space overlays

**Highlights.** The Rendering toggles `highlightRing`, `highlightRingTethers`, `highlightElevators`, `highlightMassDrivers`, `highlightMassDriverTethers` and `highlightLaunchVehicles` outline a class of structure over the finished frame with a 1 px white border, whatever the lighting and whatever is in front of it (`src/scene/Highlights.js`). Objects are tagged where they are built (`Highlights.tag(object, key)`, in `userData.highlight`, inherited by the subtree and copied by clones; the launcher's virtual object classes set `static highlightClass`, and `ModelPool` and `InstancedProxyPool` take a `highlight` option). Each frame with a class on, the visible meshes and lines of those classes go on layer 31 and are drawn alone, with an override material, into an offscreen target as a mask; a full-screen pass paints white each covered pixel next to an uncovered one, so silhouettes get a border just inside them and anything a pixel across (a distant object, a cable) shows whole. Only what is drawn is highlighted, so the ring and the mass driver also have a line along their curve that is drawn only while highlighted (`Highlights.curveStandIn`), for when they are too far away for their models. With every toggle off the pass costs nothing.

During recording, `ShotController` stops the animation loop and calls `step()`/`render()` itself, one fixed step at a time.

## Ring height and tether forces

The ring is designed on a sphere of the planet's equatorial radius (`commonRingVariables`, `tethers.js`), then fitted to the real planet (`src/ring/ringGeometry.js`):

- **Shape.** `ringPlaneOffset` moves the ring's plane along its axis (least squares). `placeAtHeightInRingPlane` then moves each point within the plane, towards or away from the axis, to `ringFinalAltitude` above sea level. The ring stays planar at a constant height. It becomes a slightly elliptical section of the flattened planet (eccentricity about 0.09 for the default ring).
- **Forces.** The ring has no stiffness of its own; only the moving ring's hoop load, constrained by the tethers. So the tethers must cancel every force on each part of the ring, in all three directions.
  - The moving ring has one speed all the way round, found from the nominal circular design. Its centrifugal load per metre acts along the curve's normal and goes as the local curvature.
  - At each tether, `RingAssembly.ringForcesAt` finds the pull that cancels gravity and that load. It then turns the tether's vertical plane about the local vertical (up to about 0.4 degrees for the default ring) so that the plane holds the whole pull.
  - `balancedPointBxAvePercent` (in `tethers.js`) finds the anchor placement at which the two staggered tether types give that pull, keeping `tetherPointBxDeltaPercent`.
  - Tethers whose designs are within `TETHER_DESIGN_STEP` share geometry.
- **Shared tether forks.** `src/tethers/forkedTether.js` generates the branches for ring tethers, launcher mooring lines and elevated-tube suspension. The catenary and stress models remain with their owners. Each end independently selects attachment curves, fork depth and fork positions; full-detail leaves terminate at exact samples of those curves. Fork junctions conserve cross-sectional area. Merged LOD branches carry their represented strand counts.
- **Tube suspension.** `TubeSuspension` connects a ring-mounted elevated evacuated tube to all stationary-ring centerline curves, including the ring offsets, stack spacing and planet transform. Trunk spacing is proportional to the local cable length (`launcherSuspensionSpacingPerLength`, capped by `launcherSuspensionTetherSpacing`), so trunks crowd together - and their narrower fans fork less - as the tube climbs towards the ring. Each fan spans from the previous trunk to the next, with attachments at `launcherSuspensionAttachmentSpacing` on each end (and on each stationary ring). Two overlapping networks cover the tube; partial end fans are clipped rather than repeating attachment points. PixelLOD builds forks lazily, keeps vertices relative to each station, and releases geometry on launcher updates. `showSuspensionTethers` controls visibility; the Launcher controls set the spacing ratio, spacing cap, attachment spacing and root radius. This is suspension geometry, not a new structural load-sizing calculation. `?preset=newZealandLauncher` selects the corrected Ruapehu site, and the launcher's siting iterates the trajectory plane so that the ring passes directly above the tube's upper end (see `LaunchTrajectoryUtils`).
- **Tube stabilization.** `TubeStabilization` runs catenary tethers (like the ring's tethers) from ground anchors on the left and right of the elevated evacuated tube up to it, at `launcherStabilizationTetherSlope` above horizontal (about 60 degrees). Station spacing and forking are again roughly proportional to the local tether length. Anchors sit on the planet's fixed ground data and re-sample as it streams in (piggybacking on `MooringCables.refreshSome`). The lines are drawn fainter than the suspension cables: thinner, with their coverage measured against the suspension trunks' diameter. `showStabilizationTethers` controls visibility; the pure geometry lives in `src/launcher/stabilizationTethers.js`.
- **Roots.** The tether geometry stops at the first fork. Below it, each tether's root (`src/ring/TetherRoots.js`) follows its trunk's catenary of constant stress down until it meets the rendered terrain under it: mountains or sea floor. Below sea level the tether is buoyed up by the water, so it hangs as a flatter catenary (`seaWaterDensity`). The roots are re-checked a few per frame as terrain tiles stream in. A tether under tension cannot hang below its catenary's lowest point; any root whose ground is deeper than that ends there (`TetherRoots.unreachable`).
- **Camera placement.** Presets whose camera positions were recorded against the old sphere-height ring set `nonGUIParams.cameraAtRingHeight`. The camera and its target are moved as the ring moved.

## Large repeated objects

Rings, tubes, rails, screws and vehicles are spread along curves tens of thousands of kilometres long. Each moving or repeated object type is a *virtual object* placed at a curve parameter inside a `ReferenceFrame`. A reference frame splits its curve into "wedges" (zones). Each frame, only the wedges near the camera get real meshes, taken from a pool of models.

The object tracker walks `system.refFrames[i].wedges[j][className]` to find trackable objects, so vehicles and elevator cars must stay discoverable there. Each provides `getFuturePosition(refFrame, dt)` (and `getFutureFrame` for orientation).

### Transit vehicle interior/exterior checks

Use `?preset=transitVehicleDollyShotAustralia` (or the **Transit vehicle dolly shot (Australia)** dropdown entry). Press **3** to track the nearest transit vehicle, **Space** to pause, then orbit and zoom through its windows and doors. **Z** / **X** toggle slow zoom in / out. Repeat from both sides and at shallow viewing angles; disable `showTransitTube` in the GUI to distinguish the vehicle's glazing from the surrounding translucent tube.

Both transit dolly presets use a 0.1 m near plane so nearby cabin surfaces are not clipped metres ahead of the camera. The production `models/TransitCar.fbx` uses solid-colour Phong materials, not image textures. Its glazing imports as opaque, and some outer window faces point into the cabin, disappearing from outside. `prepareTransitVehicleMaterials` restores translucent, double-sided blue glazing before the model pool clones it, disabling glass depth writes but retaining depth testing. Solid body and trim materials are unchanged. This is conventional alpha-blended glazing, not refractive glass; overlapping translucent surfaces can still exhibit sorting artefacts.

## Level of detail and performance

Detail is chosen from projected size in drawing-buffer pixels, not distance:

- `src/scene/PixelLOD.js` is a `THREE.LOD` whose levels have pixel thresholds. App selects visible levels before synchronizing instanced proxies; three.js also calls `update(camera)` during rendering. Levels are built lazily; expensive builds are limited to a few milliseconds per frame (`PixelLOD.buildBudget`) except while recording. A level's factory may return a Promise (built in the background; the next coarser level shows meanwhile), and a level can ask to be prefetched before it is needed. Recording removes the build budget and waits for any required asynchronous levels before drawing. `PixelLOD.viewportHeight` (set by `App.setRenderSize`) and `PixelLOD.lodBias` (set by the quality setting) feed the calculation.
- `src/scene/InstancedProxyPool.js` draws many identical objects with one `InstancedMesh` per detail level. The code that places them still works with ordinary `Object3D` proxies; `syncAll()` (called from `App.render`) copies visible, in-frustum proxies into instances relative to the camera.
- Shader programs are compiled ahead of their first use, in the background (`src/scene/precompile.js`): every 120 frames `App.precompileShaders()` hands `renderer.compileAsync` a scene of stand-ins, one per material and kind of object not compiled before, from the main scene (drawn or not, e.g. the sea surface and the atmosphere while under the sea), the sky pass and the clouds' passes. Afterwards `warmPrograms` looks up each ready program's uniforms (three.js's first-use step, which waits for the driver) within a couple of milliseconds a frame. Otherwise three.js compiles a program when it first draws with it, which stalled the first frame above the sea by about half a second. The real clouds' large texture is uploaded as soon as it has loaded, for the same reason.
- `src/app/GraphicsQuality.js` sets the pixel ratio, LOD bias and terrain threshold. In Auto mode it adapts the render resolution to the frame time. Recording forces full quality.

Where it is used:

| Object | Technique |
|---|---|
| Screws | PixelLOD per screw: three thread levels sampled per turn to a chord-error tolerance, then a cylinder; geometry shared by the left/right pair and built by Web Workers (`ScrewGeometryBuilder.js`, most urgent first, dropping builds for screws that have gone past); fast segments (up to a turn of thread) share one geometry per 0.1% of thread speed, rotated onto each segment; models handed out early enough for the first thread level to be ready (`modelRange`); objects changing size by over 25% a frame (screws flashing past a tracking camera) skip their expensive levels (`PixelLOD.fleetingRatio`) |
| Adaptive nut grapplers | Two sets of InstancedMeshes per nut (pads, hardware; one InstancedMesh per part shape) inside PixelLODs; each part fades out by its own thickness (`SubPixelFade`, rods by width rather than area), and its PixelLOD stops drawing once the longest-lasting part has faded; placement skipped when not drawn |
| Lift fans | Instanced per chunk of 32 fans with full and low-poly levels; below 1.5 px each fan fades out by its on-screen size (`src/scene/SubPixelFade.js`) instead of popping in, and stops drawing at 0.3 px. Each chunk's fans lean into the wind at its centre (1° per m/s, at most 20°), worked out when the chunk is built and rebuilt when the weather date changes |
| Brackets | InstancedProxyPool with full and low-detail (4-segment arcs) shapes |
| Transit ring segments | Instanced layers (`src/ring/RingInstancedLayer.js`) |
| Planet | Screen-space texel error, edges matched to coarser neighbours (positions and heights) for crack-free LOD transitions, without skirts |
| Sea surface | A sea-level copy of each terrain tile that has ground below sea level, using the tile's own imagery (so the water has the local ocean colour and ends at the terrain's coastline); follows the tile's LOD and culling |
| Tethers | Each copy is a PixelLOD over variants with the last forks merged (the vertical fan to the rings first), used once the merged fan is under 0.1 px; a strand count keeps the combined light |
| Tethers and cables | Drawn at their real diameters (`src/scene/structureLines.js`). Each line is a faint cable of its colour covering part of its pixel, composited over what is behind it: it darkens a bright background (the day sky) and lightens a dark one, and overlapping lines hide each other instead of adding up, so the tethers do not brighten where they fork. The coverage is a glow, greatest for a structure's thickest member and less, as the square root of the diameter, for thinner ones, held out to `structureGlowDistance`. Sub-pixel strands sum to a visible structure. The coverage is reduced by the haze of the air between the camera and the line. The line is lit by the sun, sky and ground (see Sun, sky and atmosphere), so lines in the planet's shadow only show faintly. Tether area is conserved at every fork. Tether roots reach the terrain at their anchors (see Ring height and tether forces); elevator cables are sized from the car load (`elevatorCarMass`) |
| Mass-driver tube | A 1 px line along the track once the tube is under a pixel across |
| Ocean terminal mooring cables | One merged solid cable mesh while a cable is at least 1 px across (at its nearest point); a structure line along each cable always |

The launcher's reference frames split the track into a few hundred zones, each kilometres long. A virtual object class can define `static modelRange(pixelsPerRadian)` so that only objects within that distance of the camera get models (screws use the distance at which they shrink below their smallest drawn size).

### The screw thread model

The thread's phase along the screw comes from the adaptive nut's motion (`threadTime` and `threadSpeed` in `src/launcher/launcherPhysics.js`): the thread at each point matches the nut's speed as its centre passes. With constant acceleration, the unrolled flight is a quadratic in the thread angle. The screw geometry and the grappler pads both use these functions. All presets share the symmetric centrifugal-self-load flight profile in `src/launcher/screwFlightProfile.js`, with a constant-thickness outer section and a strengthening root taper. The existing screw generator samples both radial faces and retains its shaft interior and flat, outward-facing end caps. The thread only starts where the groove between flights can hold a grappler pad plus its lift-away clearance (`threadStartDistance`, measured at the pad's inner edge using the shared thickness); before that the screw is a plain shaft and pads stay disengaged.

The screw pulls the vehicle through the grapplers' magnetic coupling, and the coupling at its weakest limits the acceleration. The first aim is to keep the minimum number of grapplers gripping as high as possible; the average matters less, and hops themselves are cheap. The second aim is few gaps. A gap is either side of a gripping grappler where the neighbour on that side doesn't grip the same flight. Eddy currents are lost at each gap, and the faster the pads slide over the flights, the more each gap loses.

`adaptiveNutGrapplerSequencingMode` selects an algorithm through `src/launcher/grapplerPlacement.js`:

- **Original** (default) uses the original position-based switchover signal and nearest flight. The lift, untwist and return to centre follow `adaptiveNutGrapplerPadLiftAwayPortion`, `adaptiveNutGrapplerPadTwistPortion` and the remaining portion.
- **OriginalConstantRate** retains that flight selection and pose mapping, but derives the switchover threshold from time. Let `a = maxRotationAway / abs(rotationRate)` be the estimated time from mid-phase to handover and `b = adaptiveNutGrapplerSwitchoverTime / 2`. The half-hop starts at `a - b`, converted back to a rotation threshold. The signal rises from zero there to one at handover, then falls on the adjacent flight. A tighter mechanical range starts the motion earlier; if `a <= b`, the pad stays retracted rather than shortening the hop. The estimate uses the current relative phase drift, so acceleration can change the timing during the hop. A fixed signal duration does not imply constant angular velocity.
- **Scheduled** uses the incoming lattice planner described below, retaining the saved value `scheduled` for compatibility. The legacy integrated scheduler has been removed. Neither original mode builds a lattice plan, and no mode uses vehicle lead.

In Scheduled mode, which flight each grappler grips, and how it moves between them, is a pure function of the time since the nut's launch (`src/launcher/grapplerLattice.js`, one `GrapplerLatticePlan` per launch screw turn). Nothing is integrated from the launch: any moment can be shown without working up to it. Values are cached on a fixed time grid, but each is a pure function of its time.
- **Range.** A grappler can follow a flight across its range of motion: `adaptiveNutGrapplerMaxRangeOfMotion` turns either side of the middle of its travel, which is fixed to the nut and bounded by the screw's mount brackets.
- **The lattice.** The grapplers hold flights from one lattice of angles round the screw, `step` turns apart: the widest spacing of whole flights under the nut that fits in the travel, so every grappler always has a lattice flight within reach. Each holds the lattice flight nearest the middle of its travel. Neighbours therefore hold the same flight in runs, which end only where the drift of phase along the nut crosses half a step: as few runs as the spacing allows. When a flight drifts past half a step from the middle, the grappler hops to the next lattice flight, letting go half a hop's time before that moment and landing half a hop's time after.
- **Alone.** A grappler that would be alone on its flight is left free until a neighbour can join it.
- **Alignment.** Where the travel spans more than one flight spacing, there is more than one lattice (every second flight from the even or the odd ones, say). The one used has the fewest runs and free grapplers over the next 2 s. A change of lattice sweeps along the nut from front to back over 1 s, so the grapplers hop a few at a time where the old and new runs meet.
- **Narrow travel.** Where the travel is less than the spacing between flights, each grappler holds the nearest flight while it is within its travel, and is free in between.
- **Low speed.** At low speed the flights drift past fast and runs are short, so the grips are chained in layers instead (`src/launcher/grapplerLowSpeed.js`). The first layer keeps one grappler engaged from as early as one can be, starting with the grip that will last longest; before each grip lets go, the next has landed (the one lasting longest of those that can take over). Each further layer is another chain of the grips left free, so the guaranteed count rises: one, two, three... The lattice takes over at the earliest time from which its fewest engaged, for the rest of the run, is at least what the layers have kept engaged over the last hop: the guarantee never falls. The layers keep starting grips for two hops after that, and each grappler joins the lattice when its last grip from them ends (keeping its flight if that is its lattice flight).
- **Parking.** Grapplers that cannot grip are parked, raised and untwisted: those not on the thread yet, and those seeing flights that drift past faster than a hop can follow. They leave and rejoin the flights through the same movements.
- **Gaps.** How many runs there are is set by the screw. The grapplers sit in a line along it and the flights are helices, so the number of flights crossing the nut is `n · rps · nut length / speed`, and a run of neighbours on one flight ends at each crossing.

In Scheduled mode, between grips the grappler hops (`src/launcher/grapplerSwitchover.js`): detach, raise clear of the flights, untwist, move round, twist to the new flight, lower, attach. The movements overlap, each with its own smooth curve over the hop (`adaptiveNutGrapplerSwitchoverTime`, 0.6 s), so the pad never stops between them. While letting go, the pad slows to a stop short of the end of its travel.

`screwThreadLayout()` decides how many starts (flights) the screw has where. It always uses the most that leave room for a pad, in a doubling sequence that ends at `launcherMassDriverScrewThreadStarts` (for 8: 2, then 4, then 8; for 12: 6, then 12). The grapplers need an even number of flights, which also keeps the screw balanced, so every number in the sequence is even. Doubling keeps the existing flights and adds new ones halfway between them. Extra starts begin at a screw segment boundary, and each grappler uses the starts of the segment it is over, so screws and pads always agree. The launcher computes the layout once and shares it with the screws, the nuts and the specs.

The launch ramp is designed from **proper acceleration**, `f = a_inertial - gravity`, in `src/launcher/rampMotion.js`. It integrates the full three-dimensional rotating-frame equation `r'' = f + gravity - 2 Ω × r' - Ω × (Ω × r)` (the [MIT 8.01 rotating-frame transformation](https://ocw.mit.edu/courses/8-01sc-classical-mechanics-fall-2016/mit8_01scs22_chapter31.pdf)). Initial load includes forward drive and support against gravity, planetary curvature, Coriolis acceleration and planetary rotation. Over `launchVehicleAccelerationTransitionTime` (2 s by default), its direction follows a quadratic ease in/out toward the vehicle's roof. An elliptical force envelope raises magnitude toward `launchVehicleRampUpwardAcceleration` while keeping forward drive monotonic; independently easing magnitude would cause a large forward-drive overshoot. When entry support is downward (centripetal acceleration exceeds gravity), forward drive is initially held constant until upward load passes zero, requiring a small initial reduction in resultant magnitude. In the launch plane, `forward = magnitude cos(theta)` and `upward = magnitude sin(theta)`; the small initial lateral component eases away too. Thus ramp curvature and forward drive are solved together, rather than independently blending their components. A constant-load middle section is solved to reach the configured ramp-exit altitude. Ramps too short to contain both transitions are rejected with instructions to raise the exit altitude, shorten the entry transition, or increase the release jerk. Actual transition times and peak load are exposed in engineering specs. Radius-design mode translates its requested radius into a target peak load; the eased ramp is no longer a circular arc.

At ramp exit, the upward load tapers to zero with another quadratic ease. Release duration is `2 * peakUpwardAcceleration / launcherMassDriverUpwardJerk`, so peak scalar upward jerk equals the requested limit (default **240 m/s³**), with zero jerk at both ends. RK4 integration and quintic Hermite interpolation preserve position, velocity and acceleration across samples. `RampSuperCurve3` supplies distance-parametrized geometry and a separate time law; the exit frame is iteratively sited at the configured geodetic position. The free-flight initial state uses the resulting exit velocity and tangent.

The nut follows the vehicle through the entry transition, detaches when forward drive becomes zero, then brakes along the remaining ramp. The braking law includes gravitational and rotational potential energy and stops at the ramp's end. The screw path covers both horizontal mass drivers and the whole ramp; acceleration/braking segment counts are accounted separately. Geometry workers, grappler geometry and scheduled grips all consume the same serializable nut time law, preserving the horizontal helix's phase and matching the changing ramp pitch. Braking threads shed starts as speed drops; below the pad-clearance threshold the shafts are unthreaded and the grapplers disengage. The final negligible-speed stop is represented by the track-braking law rather than a zero-pitch flight.

Ramp hardware uses the same track-side convention as the horizontal `CircleSuperCurve3`: outward normal crossed with forward. This keeps the left/right screw pair and its mirrored handedness continuous through ramp entry. Grappler geometry speed buckets resolve a position on the nut's current acceleration or braking branch; the same speed on the horizontal track is not an interchangeable geometry anchor. Cache keys also include the branch and loaded face. `screwContactSide` selects the rear flight face during acceleration and the forward face from the nut's braking start: magnetic attraction pulls a trailing pad forward to accelerate it and a leading pad backward to brake it. The pad contact contour follows the shared symmetric flight profile; each rib extrudes along its mid-span normal to avoid folds at the taper transition. Material properties now participate in both screw and pad rebuild signatures. Braking changes the loaded face, not the helix handedness. The motion profile remains the prescribed nut trajectory; individual grappler forces and load sharing during the face handoff are not dynamically solved.

The acceleration-to-braking face change is orchestrated by `grapplerFaceHandoff.js` in every sequencing mode. Its serialized window comes from the actual forward-force ramp-down and jerk-limited braking ramp-up, not inertial speed changes (which include gravity). A deterministic contiguous sweep transfers groups of longitudinal grappler slots; the mirrored left/right screws and top/bottom rows share each slot's maneuver. Group boundaries prefer whole strips gripping the same flight, then fewer, balanced groups. Assuming equal slot capacity, release/landing times reserve a trailing bank proportional to the declining drive and a leading bank proportional to the increasing brake. Ordinary flight-to-flight sequencing still runs; the actual attachment mask is checked so there is always an engaged bank on the required face during handoff, or an explicit support error stops placement. The handoff uses the configured `adaptiveNutGrapplerSwitchoverTime` without shortening it. Infeasible timing reports instructions to increase `launchVehicleAccelerationTransitionTime`, reduce `adaptiveNutDecelerationJerk`, or reduce the switchover time; one slot cannot perform a supported handoff.

Each maneuver lifts off, raises radially clear of the flight tip, untwists, swings to the opposite face, then retwists, lowers and reengages. Face placement and matching plate geometry interpolate only while fully raised and untwisted, so neither the contact offset nor the pad mesh flips instantly. Per-slot geometry cache keys include this blend, allowing accelerating and braking pads to coexist in one nut. Engagement colors are green while gripping and red while disengaged. Face changes do not modify the prescribed trajectory or the screw helix, and remain pure functions of parameters, launch phase and simulated time, including seeking backwards.

`crewAcceleration.js` supplies proper-force and capsule alignment for both the rendered crew and XYChart. Capsules pivot as complete assemblies, including figures and containment cylinders, to put the full three-axis load along the crew's front-to-back axis. No lag filter is applied to force direction: the physical ramp provides the easing. The four optional chart series report vehicle load direction (degrees from nose toward roof), vehicle proper-acceleration magnitude, crew front-to-back acceleration and residual sideways magnitude in m/s². These are translational loads at the vehicle reference point; finite capsule radius and rotational loads on individual occupants are not modeled. At zero load, capsules use the roof-facing rest attitude and the chart direction is 90 degrees.

The forward and upward controls are now `launchVehicleMassDriverForwardAcceleration` and `launchVehicleRampUpwardAcceleration`. `ParameterStore` accepts the former `launcherMassDriverForwardAcceleration` / `launcherRampUpwardAcceleration` names when restoring shots and parameter tracks, while new snapshots use the canonical names.

Use `npm run profile` to measure a change (see the README).

## Floating-point precision

Three.js builds each object's model-view matrix in float64 on the CPU, but the GPU works in float32. At planet scale (6.4e6 m) a float32 has a resolution of about 0.5 m. Every mesh therefore keeps its vertex positions small, relative to a nearby origin, and puts the large offset in its `position`. That covers terrain tiles (relative to the tile centre), ring and track segments, the tethers and the trajectory line (in chunks). Do not create geometry with absolute planet coordinates. Shot camera paths are interpolated in float64 for the same reason.

## Shots and recording

The shot file format is documented at the top of `src/shots/ShotFormat.js`. A shot records:

- the preset id and a full parameter snapshot (taken when the shot is exported or rendered, so it includes the sun's date)
- the simulated start time and animation state
- camera keyframes, each at a video time, possibly relative to a moving object, with a time speed
- tracks for any parameter that changes during the shot (live takes)
- output settings

The pieces:

| Module | Role |
|---|---|
| `ShotTiming.js` | The time warp. Each keyframe's `speed` is simulated seconds per video second; between keyframes `speed + 0.05` changes geometrically, and simulated time is its exact integral, with an inverse for jumping to a simulated moment. `solveSpeedFor` finds the speed that puts a keyframe at a given moment. |
| `Anchors.js` | What a keyframe is relative to: the world or one particular object (launch `k`'s vehicle, sled or nut; the transit vehicle in lane `l` at frame position `p`; the elevator car at terminus `p`). The launcher and transit system answer where any such object is at any simulated time (`movingObjectFrameAt`, `vehicleFrameAt`, `elevatorCarFrameAt`), whether or not it has a model, because their animation is a pure function of time. Also lists candidates for picking and the events (launch stages, stops, elevator departures). |
| `CameraPath.js` | Interpolation. Every keyframe is resolved to world space at the *current* simulated time, then a Hermite spline with non-uniform Catmull-Rom tangents runs through them. Tangents only use neighbours tied to the same objects. Segments are `direct` (positions on the spline) or `orbit` (the target on the spline, the camera placed by direction and log-distance, the target moving in step with the distance), chosen per keyframe or automatically. |
| `ShotController.js` | The playhead (video time; drives `SimClock`), play/rewind/speeds, the free and shot-camera views, keyframe editing (changing a keyframe's anchor keeps its view at its own moment), picking objects under the mouse, fixed-step rendering, live takes and files. |
| `ShotPathOverlay.js` | The free view's drawing of the shot: the camera and target paths (sampled over the shot, each point at its own moment; chunked lines for precision), keyframe markers and a camera gizmo at the playhead. Hidden in the shot camera's view and while recording. |
| `src/ui/ShotSidebar.js`, `Timeline.js` | The panel on the left. Plain DOM; it only calls the controller (and sets the sun parameters). It is not part of the canvas, so it never appears in recordings. |

The panel starts with **New**, **Open**, **Save**, **Save as**, and **Edit shot settings**. New creates a project and opens the same settings dialog used by Edit; Edit and Save are disabled until a project exists. Shot and video-output settings live in that dialog, while the playhead, keyframes, Render video and live-take controls remain in the sidebar. Open and Save use native filesystem handles where supported; Save updates the opened file and Save as selects a new file. Open requests read permission when needed. If the browser exposes the native picker but blocks file access, Open reports the restriction and switches to the attached, reusable standard file picker for the rest of the page session; if the browser blocks that second dialog, clicking Open again opens it directly. After standard-picker Open, Save asks for a destination rather than trusting a previously remembered overwrite handle. Browsers without native save support download saves, explicitly reporting that they cannot update the original file. Read, write and scene-restoration errors appear in the panel.

An optional `project` object in `.shot.json` records its stable id, render-folder name, and a user-supplied absolute path when available. Legacy shot files remain readable. File and directory handles are associated with that id in the existing IndexedDB store, not embedded in JSON. Save as to a different file creates a new project identity without inheriting the original project's render folder, saved render, or output path. Select an output location for the new project before rendering. Autosave also recovers new projects with settings but no keyframes. Copying a project to another browser or computer requires reselecting its export parent to grant filesystem access.

While recording, the path overlay and the tracking markers are hidden, and every frame is rendered at the output size with full quality. The fixed-step loop owns the drawing-buffer size: application resizes, including Google Earth playback, cannot override it. Quality changes take effect after recording, not halfway through a frame. Visible pixel LODs are selected before instanced buffers are synchronized; each sub-frame waits for its required asynchronous geometry. Terrain waiting also includes pending GPU uploads, and readiness timeouts fail the recording instead of silently capturing an incomplete frame.

Motion blur (`src/capture/MotionBlur.js`) is temporal supersampling: each video frame averages several sub-frames at moments spread over the shutter interval, centred on the frame's own moment. Each sub-frame is stepped and rendered to the canvas exactly as an ordinary frame (so nothing in the renderer knows about it), copied into a texture, converted to linear light and added into a float buffer; the average is converted back to sRGB and drawn to the canvas for the encoder. In adaptive mode the number of sub-frames per frame comes from the shot camera's motion over that frame's shutter (`adaptiveSubFrames`): a step of at most `motionBlurMaxStep` metres near things, growing with the distance to the nearest scenery (the closer of the camera's target and the ground) so that it moves at most `motionBlurMaxPixels` on screen. The camera's motion is measured at moments spanning the whole shutter, from opening to closing (`shutterTimes`), so the step between sub-frames really is at most that. Sub-frames sit in the middle of equal slices of the shutter, or, with `motionBlurJitter`, at a pseudo-random moment within their slice from a hash of the frame and sub-frame numbers (`subFrameJitter`). That keeps renders repeatable, and resuming partway gives the same frames. Evenly spaced sub-frames can line up with repeated structures (a step that is a simple fraction of their spacing puts every copy in one of a few places, frozen on screen at a whole number of spacings per frame); jitter turns that pattern into faint grain. Terrain is waited for once per frame, not per sub-frame.

Supersampling (`src/capture/Supersampler.js`) enlarges the canvas itself (pixel ratio = the factor) while recording, so everything sized in pixels (the clouds' targets, pixel-based level of detail, line coverage) follows; the frame is filtered down with a Mitchell-Netravali filter in linear light into the canvas's output-sized bottom-left corner (where motion blur averages it). Once the corner has been read into the motion-blur buffer or the finished CPU frame, the original full-size scene is restored before yielding, so the processing corner never appears as an inset on the page. Things whose look depends on pixel size are told the factor so a supersampled frame matches an ordinary one.

All capture modes use `src/capture/FrameCapture.js` to synchronously read the completed output pixels into CPU memory before yielding. It checks the exact drawing-buffer dimensions, flips WebGL's bottom-up rows, preserves RGB while making alpha opaque, and publishes to an output-sized software-oriented 2D canvas for the encoder. Thus the encoder never snapshots the live WebGL canvas; later rendering, resizing, or compositing cannot replace its source pixels. Readback failures and unexpected resolution changes stop recording explicitly. This trades some capture throughput for reliable frame ownership.

The render queue (`src/shots/RenderQueue.js`: the data and its pure operations, tested; `RenderQueueRunner.js`: running it in the page) renders many shots unattended. Each item holds a whole shot, so it carries its own preset, parameters, start time and output settings. Presets set construction-time options, so the page reloads to switch preset (and, by default, before every shot); the queue, the run state, the log and the output folder's handle live in IndexedDB, and `ShotController.resumePendingShot` carries a run on after the reload. Each shot is rendered by `ShotController.renderShotUnattended`, the same fixed-step path as **Render video**, with no dialogs after choosing the output folder. Interrupted queue items return to waiting and resume their saved frame ranges. `scripts/render-shots.mjs` (`npm run render`) uses the same path headlessly, with a Node-backed storage adapter and a watchdog for shots that stop making progress. With `--workers N` it renders one shot in N browsers at once: one browser's render is bound by JavaScript on one CPU core, with the GPU mostly idle. Each worker renders a range of frames into a file of its own (`ShotController.renderRangeUnattended`), and the script appends finished ranges, in frame order, to the render's segments with `RenderJob.commit`, as one browser's checkpoints would be. The ranges and their file names are planned in `src/capture/RenderChunks.js`. This relies on shots being functions of simulated time: a range that starts partway through renders the same frames as a render that got there from the start, to within one 8-bit level in a few pixels. Vite's dev server exits the process on SIGTERM, so the script removes that listener and handles SIGTERM itself, like Ctrl+C: it stops the pages, keeps finished frames and closes the browsers.

### Resumable output

Shot rendering is always segmented; there is no opt-in checkbox. At the top of Video export in Shot settings, **Video Output Folder:**, the selected parent folder's browser-provided name, and **Choose... / Change...** share one row. The name is selectable and wraps when necessary. The row's tooltip explains that the browser cannot show the full Windows path, names the actual capture-project subfolder, and explains how to restore access if its parent is not available in this browser. **Choose...** selects the parent and creates `<ShotName>.render` under it; after selection the button becomes **Change...**. Same-name projects use a project-id suffix if that folder already belongs to another project. The project remembers that destination. Interactive Render video displays a message box, without opening a folder picker or starting rendering, until that destination has been configured. The combined video and all recovery files live directly in the project folder:

```
FollowLaunchVehicle.render/
  FollowLaunchVehicle.mp4
  render.json
  segment-000000.mp4
  segment-000001.mp4
```

`src/capture/SegmentedRecorder.js` starts a fresh encoder for each independently playable segment. It checkpoints after 10 video seconds or 2 minutes of wall time, at a completed frame boundary. It finalizes and closes the clip, verifies its frame count, timestamps, dimensions and leading keyframe, then commits the manifest. `RenderJob.js` stores the frozen shot, resolved codec, application-source/dependency fingerprint, compatible decoder configuration, exact half-open frame ranges, file sizes and SHA-256 checksums. A reload ignores any unfinished/uncommitted next clip and resumes at the first unsaved frame. Simulation and shutter sample times always use absolute shot frame numbers. Automatic opening still rejects a different shot/output identity. Explicit Resume applies the currently edited rendering output (including supersampling, motion blur, bitrate and terrain waiting) to the saved shot for remaining frames, persisting it under the render lock without changing existing segments, hashes, decoder configuration or build provenance. Duration can be extended but cannot end before saved frames. Resolution, frame rate, container and the actual encoded codec must remain compatible with existing video; incompatible changes and damaged committed clips fail explicitly rather than mixing unplayable segments. Vite supplies the fingerprint through `virtual:render-build`; source edits during development invalidate it and reload the page. Asset files are not included in this fingerprint.

Sidebar and settings text is selectable for copying. Whenever Resume is disabled, the render card displays the reason and the relevant next action, not just a disabled-button tooltip. Application-version restrictions are temporarily removed: a different source fingerprint no longer disables Resume or prevents opening an existing render for continuation. The original build fingerprint remains in the manifest as provenance. Segment integrity and technical video-format/encoder-compatibility checks remain enforced; quality and appearance settings may change on Resume without consistency restrictions. Cross-version changes to rendering or simulation can still cause visual discontinuities; review saved output when resuming across such changes.

**Pause rendering** finalizes the completed frames in the current clip; it never discards earlier checkpoints. An abrupt browser/process crash can lose only the current uncommitted clip. Saved render records live under their project id in IndexedDB. The former global last-render record is read only as a migration candidate: a matching manifest id must be verified before it is attached to a project. When folder permission has expired, the card offers Check saved render without attaching the manifest or enabling Restart; a click grants access and discovers the saved state. Empty folders return to Start render. Reopening a legacy shot file through its verified native file handle reuses its existing browser-side project id. New/Open detach the previous project's active render; reopening a project restores only its own saved render, and stale asynchronous restores cannot attach to a different project. Open render rejects a manifest with a different project id before remembering its directory. Manifests without project identity are offered for recovery only when the complete saved shot matches the current shot apart from project metadata. Recovery verifies saved segments, rechecks ownership under the render lock, writes a pre-migration manifest backup, and adds project metadata without re-encoding or changing video segments. A manifest with an existing different project id is always rejected. Legacy shared-parent export locations are normalized to the project capture folder during recovery. The render card remains interactive while the editor is disabled: **Resume**, **Open render...** (choose a `.render` subfolder), **Review saved video**, and **Export saved video**. Review checkpoints the latest completed frame and remuxes all saved segments into a uniquely named `.review-<frames>-<timestamp>` video in the output folder. A modal shows the saved location with **Copy to clipboard** and **Close**; active rendering waits for Close (or Escape), then continues at the next frame without advancing simulation time during the pause. Review never requests a typed path: it uses a previously supplied full path when available, otherwise shows a clearly labeled folder-relative location using the selected output folder's name and video filename. Browsers cannot reveal absolute folder paths, and previously supplied paths cannot be verified beyond the folder name. Review requires filesystem-folder access. Completed renders are automatically remuxed into one video without re-encoding; partial exports use `.partial.mp4`/`.partial.mkv`. Clips and review snapshots are retained after assembly. Browser storage (OPFS) retains segments where folder selection is unavailable, and assembled videos are downloaded; storage quotas/eviction still apply.

The batch queue and CLI retain their independently selected output folder: combined videos go there, with recovery clips in per-shot `.render` subfolders. The CLI uses `--out`; rerunning a command resumes an interrupted shot. `--overwrite` preserves the old segments and creates a new timestamped render subfolder. Ctrl+C attempts to save completed frames before shutting down; a second interrupt exits immediately. Only one CLI instance should use a given output folder at a time.

Shot settings has a single **Choose... / Change...** button and never requests a typed path during folder selection. The picker starts in the project's remembered parent folder when available, otherwise the standard Videos location. With no selected parent, the display reads `No folder selected in this browser.` An explicitly saved absolute path is still retained for review-video paths, but is not presented as if the folder picker supplied it. Render queue retains its full-width, wrapping output-folder row and separate **Full path...** action, where the entered path is the queue output folder itself. The saved render-folder name remains stable after renaming the shot, including when reselecting its parent folder. Display-path changes do not invalidate otherwise identical rendered frames, but a different project id is rejected before reopening or restarting a render.

`VideoRecorder` encodes the canvas with WebCodecs through mediabunny:

- AV1 is preferred; it falls back to H.264, then HEVC, then VP9.
- A null/zero bitrate uses strict constant quantization, including the first frame of every segment: AV1 32, AVC/HEVC 16, VP9 16. The same quality configuration is used for capability probes, segmented capture, live takes, the queue and CLI. There is no automatic bitrate fallback when quantizer control is unsupported; another supported codec is selected or an explicit error is shown. Positive bitrate overrides retain bitrate-targeted encoding. These are high-quality lossy 4:2:0 outputs, not lossless masters; bitrate/file size can grow substantially.
- Existing segments are preserved on resume. New segments use the current quality policy; previously compressed detail cannot be recovered, and incompatible decoder configurations still prevent appending. AV1 may lower its level/tier when switching to constant quality; this is permitted only with unchanged profile, bit depth, color signalling, dimensions and codec-private data. The manifest retains the original, higher decoder requirements.
- Output is MP4 or MKV.
- Shot recordings use durable segments; live-take encoding still uses a single output file.
- The render card shows **Start render** when no saved render is known, otherwise **Resume** and **Restart**. Restart requires confirmation, snapshots the current edited shot/settings (including supersampling and motion-blur limits), recomputes the frame count, and deletes only segment files for that render's container in its own folder, including unfinished segments. Existing exported/review videos are retained (normal output is replaced on completion). Encoder support is checked before deletion, and reset/deletion runs under the same cross-tab lock as rendering. The manifest is reset before segment removal so interruptions cannot leave progress pointing at deleted clips.

Window regeneration is controlled by optional `shot.regenerateWindow = { enabled, start, end, continueUnfinished? }`, in video seconds. These operation settings are excluded from render identity. `RenderJob.regenerationPlan` selects existing half-open segment intervals overlapping the window and rejects incompatible project, format or duration changes. The controller renders each selected segment at its absolute frame indices with the current shot snapshot. `SegmentReplacementRecorder` encodes to a unique `segment-<index>-r-<generation>.<container>` file, validates frame count/timestamps/decoder compatibility, then atomically publishes its filename and checksum in the manifest. Original clips remain recovery copies. Other manifest segment entries and files remain unchanged. `regenerations` stores the shot/build provenance for each generation. Only after every selected segment commits does assembly combine all saved segments; cancellation or failure preserves unfinished originals and the prior assembled output. Full restart deletes this render's canonical and revision segment files and clears regeneration history. The existing cross-tab render lock and project-ownership checks also protect window regeneration. The sidebar has a separate collapsible section with enable, start/end and playhead-based Now controls; complete renders can be regenerated without enabling a destructive restart.

The optional `regenerateWindow.continueUnfinished` control defaults to false. When enabled, completed window replacements are followed by ordinary checkpointed generation from `job.savedFrames`, using the current shot and output settings, before assembly. Both stages run under the same render lock and project ownership checks. Pausing or failing either stage prevents assembly and retains committed work.

## Testing

- `npm test` runs the unit tests: physics maths, the shot format, the camera path, the time warp, supersampling filter weights and the render queue.
- `npm run lint` runs ESLint.
- `npm run smoke` loads the full app in headless Chrome/Chromium and fails on any console error. Use `SMOKE_GPU=1` with real hardware; the software renderer takes over a minute to decode a single terrain tile. `--eval "<js>"` runs code against `window.tetheredRing` and prints the result, `--steps <file.mjs>` runs a multi-step check with screenshots, and `--page /tests/planet.html` targets a standalone test page. `SMOKE_DUMPIO=1` passes the browser's own output through and `SMOKE_CHROME_ARGS` adds browser flags; together with Mesa's `AMD_DEBUG=ps,stats` or `INTEL_DEBUG=fs` (and `--in-process-gpu --disable-gpu-sandbox`) they print each shader's registers, spills and size as the driver compiled it.

### Performance and visual checks

- `npm run bench:clouds` renders the views in `tests/bench/cloudViews.json` at a fixed graphics quality (`BENCH_QUALITY`, default High: Auto would follow the frame time) and reports the GPU time of the cloud pass and of the frame, with a screenshot of each. `--render-node /dev/dri/renderD12x` picks one GPU on a Linux machine with two. `BENCH_PASSES=1` times each of the renderer's passes (the times include the GPU waiting for the CPU, so a pass of many draw calls can read high); `BENCH_COST=1` counts the march's work per pixel (`Clouds.setCostView`) and saves a heat map; `BENCH_MOTION=kind:amount:frames` saves the frames of a camera move (strafe, dolly, pan or orbit) with simulated time held. Compare a change with a baseline rendered with the same views in the same order: terrain loaded for one view can stay loaded for the next.
- `tools/perceptual_diff.py` judges whether a change can be seen: per 16 x 16 block, whether the candidate differs from the baseline by more than encoding the baseline as high-quality AVIF (AV1) does, and the difference survives encoding. A good lossy codec spends its bits on what the eye would notice, so what it leaves out could change unseen.
- `tools/motion_artifacts.py` looks for flicker, shimmer and sliding in a camera move's frames: what is left after block-matching motion estimation (as a video encoder does it), and the x264 and AV1 inter-frame bytes, against a baseline's.

    POSIX:       .venv/bin/python -m tools.perceptual_diff --baseline .scratch/bench/base --candidate .scratch/bench/now
                 .venv/bin/python -m tools.motion_artifacts .scratch/bench/now/<view>.motion --baseline .scratch/bench/base/<view>.motion
    PowerShell:  .venv\Scripts\python.exe -m tools.perceptual_diff --baseline .scratch\bench\base --candidate .scratch\bench\now
                 .venv\Scripts\python.exe -m tools.motion_artifacts .scratch\bench\now\<view>.motion --baseline .scratch\bench\base\<view>.motion

  Both need ffmpeg (with libsvtav1 and libx264) and ffprobe on the PATH, and numpy and Pillow in the venv.
- `SMOKE_REMOTE=user@host` runs the browser of `npm run smoke` and `npm run bench:clouds` on another machine over ssh, on its GPU (for a laptop's integrated graphics), with the page served from here through ssh tunnels; `SMOKE_SSH_ARGS` adds ssh options (a key, `-o IdentitiesOnly=yes`) and `SMOKE_REMOTE_CHROME` names its browser (default `chromium-browser`). Tests views of one cloud type each: `npm run bench:clouds -- --views tests/bench/cloudTypeViews.json` (`Clouds.setCloudTypeTest`).

## Generated ground

Close to the ground the baked imagery (about 100 m pixels on the Big Island) and heights (150 m) run out of
detail. Inside a region with ground data (`assets/hawaii_ground`, baked by `tools/ground_cover.py`; see
docs/ASSETS.md), `CubedSpherePlanetRenderer` goes on refining below the deepest baked tile, down to LOD 20 (tiles
about 10 m across, vertices 0.4 m apart), making each tile on the spot:

- **Shape** (`groundData.js`). The region's own 30 m heights (bicubic), then the coast: beaches slope gently into
  the sea, low lava shores end in a bench a metre or two high, and cliffs drop straight into it, along the 10 m
  coastline, not the 30 m heights'. On that, relief from noise, by the ground's kind (a'a rubble, pahoehoe lobes and
  tumuli, cinder, sand, vegetation), with only the octaves the tile's grid can show, fading in as it gets finer.
- **Look** (`groundDetail.js`). The tile shows its baked ancestor's imagery. The region's cover splits each imagery
  pixel into its kinds, as patches, tree crowns, grass bunches (or turf, where the
  imagery is green), a'a clinker, pahoehoe plates and ropes, lapilli, rippled sand with a wet swash, and stones, each
  in its own colour and relief (bump-mapped), keeping the imagery's average colour. Near the coast, where the
  imagery's pixels are partly sea, the kinds' own colours are used. Crowns and shrubs are painted on the ground, so
  from near their height the shaded ground under them is drawn instead. Snow lies on Mauna Kea and Mauna Loa from
  December to March (`setGroundSeason`, from `Planet.setDayOfYear`), patchy, on north-facing slopes and hollows first.
- **One ground for every tile.** Nothing in a tile's shape or look depends on the tile, so nothing changes at a tile's
  edge, whatever the levels on either side, and whether the tiles are generated or baked (baked tiles in the region,
  from level 9 down, have the look and the region's heights too):
  - Heights, sea floor included (GEBCO bathymetry in the region's data), come from one function of position.
  - Tiles join by one rule: every vertex on a tile's boundary takes the position and normal of the coarsest drawn
    tile touching it there (its edge neighbours, and the diagonal one at a corner), from that tile's drawn geometry
    (`_updateEdgeMorph`, `_buildTileGeometry`). A plain baked tile counts as coarser than one with the region's
    heights, and both as coarser than a generated one, of the same level. Coarser tiles are built first, and a tile
    is rebuilt when one it took its boundary from is.
  - The look samples the region's data on the GPU (`groundTextures.js`): its chunks as layers of texture arrays, with
    a border of one cell from their neighbours, in a coarse copy (cells 4 x 4, for the whole of what is in view) and a
    full one (for the nearer tiles), blended by the ground a pixel covers; with the ground's slope, which is the
    shading normal (not the tiles' vertex normals, which depend on their level).
  - Patterns are functions of the position in the region's plane (east and north of its middle). Each band's
    per-tile offset is worked out in float64 and reduced modulo 20 noise periods, a whole number of periods for every
    scale the shader applies to the coordinates.
- **Cost.** A baked tile whose children would be generated is refined by its vertex spacing (`GROUND_SSE_PIXELS`),
  not its texels (its children show the same imagery), and nothing is generated over open sea. On the B70 at 720p
  the generated ground costs about 0-2 ms.

`?ground=0` turns the generated ground off, `?groundDetail=0` its look (shape only), and `?groundDebug=1` shows the
kinds as colours (red lava, brighter for a'a; green vegetation, brighter for trees; blue sand; magenta cinder).
`tests/bench/groundViews.json` (written by `scripts/bench/groundViews.py`) are views from the Kona coast to Mauna
Kea's summit and of the coasts, for `npm run bench:clouds -- --views tests/bench/groundViews.json`; their cameras
are placed on the terrain as drawn (`camera.eyeAboveGround`).

Seams are checked by two scripts:

- `scripts/check-seams.mjs` (Node, no GPU) runs the renderer's tile selection and geometry for a sweep of camera
  positions over the region (points along the coast and over a grid, at heights from 2 m to 2.5 km, four headings,
  and descents from 4 km to the ground, so tiles refine and coarsen through their levels) and checks every edge of
  every drawn tile (`measureSeams`): the gap to the drawn tile across it, and whether one is there at all where the
  edge is on screen. `--quick` takes a few minutes, the full sweep (about 20,000 positions) about half an hour.
- `scripts/check-visual-seams.mjs` (headless Chrome, on the GPU) renders views of the sweep with a pass of each
  terrain tile's id and distance, and measures the step in brightness across every on-screen boundary between two
  tiles (not at a silhouette or under the sea surface), beyond each side's own gradient, against the texture's
  variation beside it. `SEAM_SELFTEST=1` darkens every other tile, to check what it finds.

    POSIX:       node scripts/check-seams.mjs --quick
                 node scripts/check-visual-seams.mjs --every 8 --render-node /dev/dri/renderD129
    PowerShell:  node scripts\check-seams.mjs --quick
                 node scripts\check-visual-seams.mjs --every 8

## Sun, sky and atmosphere

- **Sun position.** `src/physics/solar.js` gives the subsolar point from the day of year and UTC time (NOAA approximation; effects longer than a year are ignored). `App.updateSun()` points the sun light along it every step, from the `sunDayOfYear` / `sunTimeOfDayUTC` parameters plus the simulated time. Left automatic, `App.resolveSunDate()` picks a repeatable daytime for the preset's opening view. Presets that place the sun themselves, and other bodies, keep their own.
- **Sun disc.** `SkyPass` draws the sun's disc and glow beyond the Moon. Seen through the air, the atmosphere shader draws it instead, because the sky is drawn over the sky pass.
- **Sunlight and skylight.** `src/scene/sunAndSkyLight.js` patches three.js's lights chunk, so every lit material (terrain, sea, ring, launcher, vehicles) is lit per fragment by the same atmosphere model as the sky:
  - The sun (`Lighting.sunLight`, intensity pi: full albedo under an overhead sun) is dimmed by the air between the fragment and the sun, reddening near the horizon, and is cut off where the planet is in the way. So the night side, ring and launcher included, is in the planet's shadow.
  - The ambient light is a hemisphere: the sky from above (`src/scene/skyIrradiance.js` integrates the sky's radiance for each sun elevation; it thins out with height) and the light bounced off the ground from below.
  - The scene's `AmbientLight` adds a little moonlight-coloured light on top, so things stay visible at night.
  - The lighting is only active while App renders the main scene (`Lighting.updateSkyLight`); the sky pass and other scenes keep three.js's plain lighting. Tethers and cables (`structureLines.js`) use the same model per vertex.
- **Atmosphere.** A shell 60 km above the ellipsoid, drawn from inside (its far side) and shaded per pixel by ray-marched single scattering (`src/shaders/atmosphere.frag.glsl`):
  - Rayleigh and Mie scattering with exponential density.
  - Sunlight attenuated along its path to each sample by the Chapman function.
  - Output is premultiplied over the background, dimmed by the air's transmittance, so stars fade by day.
  - From space it is the limb glow; from inside it is the sky. There is no switch-over between the two.
  - Like the sea fog, it is solved against the ellipsoid relative to the camera, with the large terms in float64 (`Planet.updateAtmosphere`).

**View status.** A readout in the bottom-right corner (`src/ui/ViewStatus.js`, **Rendering → showViewStatus**) shows the camera's latitude, longitude, altitude, heading, pitch and field of view, the date and time of day (UTC and local solar) and the simulated time; its Copy view button copies a link (`?preset=…&view=…`) holding the preset, the start's day of year and time of day (always), the simulated time, the camera in the planet's frame and every parameter changed from the preset's, which reopens exactly that view, paused at that moment. It is for reporting and reproducing what is seen; it is page HTML, so it is never recorded.

## Launch vehicle plasma and exhaust

From the moment a launch vehicle leaves the evacuated tube, the air it flies through glows (`src/launcher/LaunchVehicleGlow.js`, physics in `src/launcher/hypersonicGlow.js`, tested in `tests/launcher`):

- **Plasma.** An envelope of hot gas surrounds the vehicle from the tip of its nose, widening along the body out to 1.2 body radii, and runs on into the wake. Each point of the trail glows as the air was heated when the vehicle passed it (as the radiative heating, density x speed^4), the envelope around the vehicle brightest; the wake cools over `launchVehiclePlasmaCoolingTime` from white-pink through orange to red, and spreads as the hypersonic far wake does (radius ~ (Cd A x)^(1/3)), keeping its light per unit length. So the trail fades by about a hundred times as the vehicle climbs from the tube's exit (32 km) to 65 km.
- **Exhaust plume.** The hydrolox plume expands round the nozzle's lip by the Prandtl-Meyer angle to the air's pressure (from the nozzle's area ratio and `launchVehicleEngineChamberPressure`), is confined by the oncoming air (its thrust against the dynamic pressure) or by the base's wake, and balloons once the air is too thin to hold it. Its light follows the propellant flow in the trajectory's telemetry and fades over a few Mach-disk distances; near sea level the Mach disk is a bright band.

Nothing is remembered between frames: each frame the plasma of every launch in flight is rebuilt from the vehicle's trajectory at earlier times (`frameAt`), so it is a function of the parameters and the time, and any frame of a shot renders on its own.

The plasma and the plume are tubes of light with a Gaussian cross-section (`src/scene/GlowTube.js`). The mesh is a closed tube bounding the light; only its far side is drawn, and `glowTube.frag.glsl` integrates the light along each line of sight in closed form (with erf), between the tube's ends, so it is right from outside, from inside (a chase camera in the wake) and end on. Tubes narrower than a pixel are widened and dimmed to keep their light, so a distant trail does not break up. All the glow is screen-blended (`src/scene/glowMaterials.js`), so a faint glow over a bright sunlit cloud stays faint. The tubes are in a scene of their own (`launchSystem.glow.scene`), not the main scene: the clouds' distance prepass would treat them as solid, and since they fly above the clouds they are drawn under the clouds from below their tops and over them from above. **Rendering → showLaunchVehiclePlasma / showLaunchVehicleExhaust** turn them off; `launchVehiclePlasmaBrightness` and `launchVehicleExhaustBrightness` scale them.

## Weather and clouds

- **Weather.** `src/physics/weather.js` gives the weather at any place and date: cloud cover, the low and high cloud layers' heights, rain and its convective share, and humidity, from a reanalysis climatology (`tools/sources/build_weather.py`; see docs/ASSETS.md) moved by the procedural lows and highs that also turn the wind (`src/physics/weatherNoise.js`). It is a pure function of place and date, so shots repeat. Squalls under heavy showers strengthen the wind on the sea (`seaWindAt`), which the boats and waves use.
- **Weather map.** `src/planet/clouds/weatherMap.js` evaluates the same formulas on the GPU into an equirectangular map (cover, rain, convective share, high cloud; low cloud base and top, wind), redrawn when the date changes. A test page check confirms it matches the CPU.
- **Clouds.** `src/planet/clouds/Clouds.js` draws volumetric clouds over the scene at half resolution, in three passes: a distance prepass (so clouds stop at the ground and at structures), a ray march through the shell from sea level to 13 km, and a composite. Cloud shapes come from tiling Perlin-Worley noise (`cloudNoise.js`), thresholded so the fraction cloudy matches the cover, anchored to the planet and drifting with the wind by flow-mapping. Convective weather gives cumulus that tower in showers; otherwise the layer is stratiform. Lighting uses the sun (through the cloud, with a two-lobed phase function and approximate multiple scattering), the sky and the ground (sunAndSkyLight.js), then the air's haze in front. Too far away for single clouds to be told apart, the density becomes its expected value, with large-scale structure added from a coarser tile of the same noise. Farther still, where a pixel covers kilometres (from high orbit out to whole-Earth views), the clouds blend into a flat layer of the satellite imagery's opacity, lit by the sun and the sky on it, and denser seen aslant as the march's clouds are. The cloud target stays at half resolution from every height, so nothing changes at once as the camera climbs. The march samples only points fixed to the planet: it crosses the cells of a grid in the planet's axes (powers of two growing with the distance, so each divides the next), integrating the density across each cell's stretch by Simpson's rule from the grid's planes, with coarse cells skipped where the weather's layers or bounds on the noise (`cloudNoise.js` occupancy) show they are empty. Moving the camera changes only where the clouds are seen from, never what is sampled, so they do not shimmer, slide or pop; nothing changes from frame to frame, so recordings are repeatable. **Rendering → showClouds** turns them off.
- **Cloud types.** At every altitude the cloud cover is the satellite snapshot's (`src/planet/clouds/realClouds.js`, data in `assets/clouds`; see docs/ASSETS.md), the one nearest the simulated date in the year, so the sky seen from the ground matches the Earth seen from space; it is a real day, not the weather's, so the clouds do not line up with the weather's rain and wind. Without the imagery the weather's cover is used. Where the noon sun was low on the snapshot's day (below 15° to 25°: towards the poles, and down to about 50° of latitude in midwinter) the weather's cover takes over from the imagery's: over snow and ice in grazing light the satellite's neighbouring passes look very different, and the imagery's clouds showed their edges as arcs and straight lines. The cover is shared between two layers: high cloud (cirrus, cirrostratus) takes the thin part of the opacity as far as the reanalysis has high cloud often, and, being thin, covers more of the sky than its opacity, as hair-like streaks a few hundred metres across (fine noise stretched east-west along the planet's latitude and longitude, so it stays fixed to the planet, and bent into curls by the patches' noise; or small cells for cirrocumulus, `Clouds.cirrocumulus`), filling in to an even veil of cirrostratus where the high cloud is most opaque; low cloud takes the rest, as a few fair-weather cumulus where there is little (always a few), stratocumulus and then a stratus sheet as it rises, and towering cumulus in showers where the imagery shows cloud. Far away each layer's density becomes the expected value that gives its share of the opacity, so from space the clouds are the imagery. The haze through thin air is on the ground's own scale (`atmoHazeScale`), which turns the dark sea blue from space, and the sea surface adds the blue light deep water sends back. Over the clouds the haze is the brighter of the sky's light and its own physical scale (with multiple scattering), so clouds near the horizon seen from orbit are hazed blue-white rather than reddened.
- **Weather effects.** The same pass shades the scene under the clouds (screen space: from each pixel's scene point it marches towards the sun through the clouds, and dims the scene by the sun's share of the light there times that transmittance, and the sky's share under overcast), adds rain shafts under raining clouds and haze, mist or sea fog from the surface humidity (both cut visibility, lit by the sun reaching the end of the line of sight), and rain streaks over the view when the camera is in the rain. The reanalysis's rain is an area average; under the raining clouds it is heavier (`showerRain`), which also sets how high showers tower.

## The sea

On planets with oceans (`planetSpec.hasOcean`), the planet renderer draws the sea surface from above (see the table above). `src/planet/Ocean.js` handles being in the sea. When the camera is below sea level and above the sea floor, there is no sky: the background is the water colour, which darkens with depth, and the underside of the surface is drawn around the camera, out to twice the visibility. The underside follows Snell's window: within 48.6 degrees of the vertical it is mostly clear, reflecting more towards the window's edge (Fresnel's equations from water into air, softened by the ripples); beyond that it reflects totally and shows the water colour, opaque. A second copy of the disc draws that opaque part in the opaque pass with depth writes, so nothing above the surface shows through it, whatever order it is drawn in. Things fade into the water colour by how far the line of sight travels through water (`underwaterVisibility`, a visual cue rather than realism). The evacuated tube has no water inside it, so `src/planet/waterFog.js` leaves out the part of the line of sight that is inside the tube. It models the tube as a cylinder along its direction at the point nearest the camera (`launcher.tubeNear`), relative to the camera, and solves per fragment in the fog shader chunks. From inside the tube, the tube is clear and the water beyond its walls is fogged; from outside, looking through the tube adds no fog for the stretch inside it.

The surface seen from above (`CubedSpherePlanetRenderer._createWaterMaterial`) is the imagery's ocean colour as a mostly clear body of water, with a surface on top: wind-driven waves (`src/planet/seaWaves.js`) that reflect the sky by Fresnel's law (the sky by the atmosphere's own model) and glint in the sun, plus gusts and whitecaps. The waves are 72 trains in fixed directions whose phases are a pure function of place and simulated time, split per tile in float64 like the sea's noise. The wind at the camera's point on the sea, the same wind the sailboats sail in, sets only their amplitudes: the mean square slope is Cox and Munk's for the wind speed, and the trains are weighted towards the wind's direction. Waves too fine for their pixel are left out, and their slope variance roughens the glint instead, so it spreads into a glitter path with distance; that roughness follows the wind where it is (the weather map's wind, `seaRoughnessHere`), not the camera's, so from space the glint follows the weather instead of changing all at once as the point under the camera moves. The reflection is averaged over the sea's slopes: wave faces tilted away from the viewer are hidden behind those tilted towards it, so a rough sea reflects about 30% of the sky near the horizon (more only when calm), and sky from higher up than a mirror would. Whitecaps cover Monahan's fraction for the wind, in lacy patches a metre or two across. Wherever the sea is drawn in place of the surface (the tiles' and the camera disc's undersides from above, and the sea the sky draws near the horizon), it reflects the sky in the same way.

Seasonal sea ice (`src/planet/seaIce.js`, data in `assets/sea_ice`; see docs/ASSETS.md) is drawn on the sea surface, and on the ground just above sea level so it reaches the shore, for the simulated date (`showSeaIce`).

Sailboats (`src/scene/Sailboats.js`, model `models/sailboat.obj`) are drawn within 20 km of the camera while it is below 30 km, as references for scale (`showSailboats`): some at anchor close to the shore without sails, the rest sailing reaching legs to and fro, more of them near the shore. Where they are comes from a cell grid seeded by the cells' indices and the terrain heights of fixed tiles (`Planet.fixedHeightSampler`: the deepest tile at each place, not whatever is loaded for display), and where they sail from the simulated time, so they are the same on every machine. Their wind is the weather at the simulation's start date (`seaPlacement.windAt`, from `src/physics/wind.js`: a reanalysis climatology with procedural eddies; see docs/ASSETS.md), so changing the start date places them again. They keep clear of sea ice. They cast and receive shadows from the sun's local shadows (`Lighting.enableLocalShadows`: a 80 m frustum on the boat nearest the camera); because three.js looks shadows up from float32 world positions (good to ~0.5 m at planet scale), the boats' materials look them up from their position relative to the boats' origin instead.

Container ships (`src/scene/ContainerShips.js`, model `models/container_ship.obj`) sail the lanes of `src/data/shippingLanes.json` and lie at its anchorages off major ports (`showContainerShips`). Lanes are waypoints joined by great circles; each direction keeps to starboard, and `tools/check_shipping_lanes.py` checks every lane and anchorage against the elevation data (run it after editing them). Ships come in three sizes built from the one model (`SIZES`: the hull's midbody lengthened or shortened by whole bays, the beam scaled to the rows), with the superstructure in a random midbody bay, hull colours of the main lines, and containers stacked to random heights from the ship's load (`shipDesign`, tested in `tests/ships`). Their positions are a function of the simulated time and their designs of their seeds; anchored ships are placed from fixed terrain tiles, like the sailboats. The launcher gets ships of its own (`setLauncherTraffic`, from `launcher.pathPoints`): one lying within a few kilometres of its start and a dozen sailing to and fro along its mass driver's underwater stretch, within 10 km of it; a launcher on land gets a small anchorage and a lane at the nearest deep water. Cutters (`models/warship.obj`), white for the coast guard or grey for the navy, sail every lane, lie off about half the anchorages, and two coast guard cutters patrol each underwater launcher back and forth: one along its whole corridor, one around its start. From above the sea, a ship's hull fades into the water below the waterline over a few metres; the sea's own darkening of what is under it stays gentle so the submerged launcher tube stays in view.

An underwater launcher has an ocean terminal at its breech (`src/launcher/OceanTerminal.js`, model `models/launcher_ocean_terminal.obj`; `showLauncherOceanTerminal`), when the breech is at least 45 m down. The model has no materials, so `terminalModel.js` finds its parts by name and shape: the windows and doors by their size, the lamps by the downward faces of the lamp heads, and the breech and anchor points from its `_marker` rings. It triangulates the walls (n-gons with holes for the windows) by ear clipping, as OBJLoader's fans would cover the windows.
- The underwater terminal is placed with its launcher marker at the start of the tube (`launcher.startFrame()`), along the tube and level. The elevator shaft is stretched from the floating terminal down to it.
- The floating terminal and its pier turn about the shaft so that the pier points downwind (the wind at the start date, as for the ships). The underwater terminal does not turn.
- Two mooring cables run from each anchor marker, splayed diagonally out from the terminal's ends (`AnchorCables.js`). Each hangs as a catenary that meets the sea floor level at its anchor, 1.2 times the depth away. They are drawn as solid cable up close (one merged mesh) and as glowing structure lines from afar, like the launcher's mooring cables. The anchors follow the streamed terrain.
- Cargo traffic (`terminalPort.js`, a pure function of the simulated time, tested in `tests/launcher`): feeders (the container ship's smallest size) call at the berths either side of the pier in turn, on the launch cadence (below). Each sails in from 8 km downwind and is moved sideways onto its berth. A pedestal crane on the pier's edge (slewing, luffing jib, rotator spreader) lifts 5 to 10 containers off it, each the top of its stack within reach, onto a rack beside the crane. A lift-AGV carries each into the terminal through its door. The ship then turns away and sails off downwind. `TerminalTraffic.js` draws the ships (built by `ContainerShips.buildShip`), the cranes, AGVs, racks and containers in transit.
- Launch cadence (`src/launcher/launchCadence.js`, tested in `tests/launcher`): `launchVehicleSpacingInSeconds` is the one cadence. Launch k starts accelerating at launcher time k × spacing (simulated time `launcherStartDelayInSeconds` + k × spacing / `launcherSlowDownPassageOfTime`). At a launcher with an ocean terminal (decided from the breech's depth, not from whether the terminal is drawn), each launch's vehicle, nut and sled are first drawn out of the underwater terminal along the line of the tube, from 120 m behind the breech, over `launcherTerminalEgressDuration` (launcher time, so deltaT runs from minus that). They start from rest and arrive at the path's starting speed, or at most 3 m/s. The feeders call every launch, or every few launches when launches come faster than the berths can take ships (900 s). Each ship's containers are in the terminal and loaded by the time its launch leaves the bay (`terminalPort.terminalSchedule`). The launcher's launch stride is then a whole number of ships. The launcher's clock runs during the start delay so that the first egress can happen then; the screws still wait for the delay.
- Between dusk and dawn (the sun below 2 degrees, fully on by -4), the lamps light the pier and the things on it. They are spotlights computed only in those materials' shaders (`portLamps.js`, with lamp positions in view space from float64 matrices), not three.js spotlights, which every lit material would pay for. Their lenses glow, faint beams hang below them, and the terminal's windows and doors glow.

The tube's wall is clear, with a faint surface (`src/launcher/tubeWallLook.js`): it is more opaque at grazing angles, as glass is, with faint streaks along it, soft mottling and panel joints every 12 m. The detail fades out below a pixel.

From above the sea, `src/planet/seaDarkening.js` fades things into dark water by the length of the line of sight that lies inside the sea, so the sea floor and the lower slopes of islands beyond the horizon do not show through the water. The disc around the camera also acts as an opaque underside for rays that dip under the surface. The fade is added to three.js's fog shader chunks, so every built-in material gets it, and its uniforms are shared by reference across materials. The sea floor, the sea's underside and the surface's gusts and whitecaps use the same planet-anchored fractal noise (`src/planet/seaNoise.js`). The tube's far-away line, drawn over the surface, fades out under the water instead of darkening, as the cables do.

Where the mass-driver tube's centre is below sea level, `src/launcher/MooringCables.js` holds it down to the sea floor with inverted Vs of cables (`launcherMassDriverMooring*` parameters). There is one mooring every `launcherMassDriverMooringSpacing` metres, starting half a spacing in from the tube's end. Like the ring's tethers, each leg forks `launcherMassDriverMooringForkLevels` times on its way up: halfway up, then halfway along the rest, and so on, halving its cross-section each time. So one pair of anchors holds the tube at 2^levels points spread evenly over its spacing. The anchors use the streamed terrain heights and are re-checked as tiles load.


### Telemetry chart

`scene/XYChart.js` draws physical telemetry to a canvas texture in the orthographic overlay, including labels, translucent background, line patterns and a time-range overview. This keeps the complete chart in WebGL captures. The cursor is a separate line, so advancing the clock does not repaint the texture. Resizing redraws at the new canvas dimensions with fixed label font sizes and replaces the GPU texture when its dimensions change; the old texture is disposed. `chartModel.js` handles finite scales, bounded ranges, interpolated window clipping and stable colors; `chartSeries.js` maps existing shot parameter keys to curve names. Curve visibility changes redraw cached telemetry without rebuilding launch trajectories. Units share a panel by default; per-curve panels can reveal small signals independently.

`ui/ChartControls.js` provides the searchable curve picker, pointer/keyboard range handles, a draggable header and eight resize handles. Layout edits use `chartModel.editChartRect` to keep the chart within the scene frame, then update the persisted percentage parameters. All chart parameters live under Controls → Chart, including layout percentages and opacity; no options are added to the shot sidebar. DOM controls follow the rendered chart through letterboxing and are excluded from captures. Chart controls update the live preview. The explicit **Apply chart settings to shot** action calls `ShotController.applyChartSettingsToShot`, which copies only chart parameters into the current shot and schedules a recovery autosave. Camera keyframe edits leave chart settings unchanged. `syncShotFromApp` preserves the applied chart parameters during Save, export and render setup, so an unapplied preview cannot silently overwrite them. Existing curve parameter keys are retained, and missing chart settings in older shots reset to the preset when switching projects. Additional imported telemetry curves also appear in the picker, with hidden names persisted in `chartHiddenCurves`.

`launcher/grapplerTelemetry.js` samples launch 0 through `virtualAdaptiveNut.grapplerStateAt`, the same calculation used to place the grapplers. Sampling is lazy, bounded to 1,601 samples per window and refreshed when engineering settings or the time window change. Curves show the percentage engaged and the first grappler’s angle and physical lift/radial travel. The time axis follows launch 0’s adjusted clock, not video seconds.

### Master visual exaggeration and entrance clearance

Rendering's `visualExaggerationX` control (the master, default 1X) runs from 1X
to 1000X. The configured `launcherVisualRadiusScale` and
`launcherVisualLengthScale` are reference scales at 80X. ParameterStore derives
each effective scale as `1 + (reference - 1) * (visualExaggerationX - 1) / 79`;
1X restores physical scale and 80X preserves a calibrated preset's appearance.
The references default to 80, so in uncalibrated presets (such as
`newZealandLauncher`) the master acts as a direct multiplier of the rendered
radius and length. `visualExaggerationR` (default 1X) then multiplies the
effective radial scale only, making the rendered vehicles and tube look shorter
and stubbier. The camera ranges (`massDriverCameraRange`,
`launchSledCameraRange`, `vehicleInTubeCameraRange`, `lauchVehicleCameraRange`)
are multiplied by the effective rendered scale, so exaggerated adaptive nuts,
sleds and vehicles get models - and keep their level of detail - from
proportionally farther away. The Spaceport preset uses 1000 radially and 900 longitudinally at
80X (`visualExaggerationX: 80`). Station core, panel cross sections, and
sled clearance follow the same effective scales. Its track length blends from physical acceleration sizing at 1X to the
configured 110 km target at 80X; the capture fit follows the displayed sled envelope.
Older shots that saved the control's previous name (`visualExagertion`) are
upgraded on load (`upgradeVisualExaggeration`).

The static entrance tube extends behind the launch origin to enclose the staged
nut's displayed aft end, using the launch train's shared vehicle-centre pivot.
This also applies to a single staged train (about 40.9 km of entrance extension
for the Spaceport at 80X, versus about 10 m at 1X). Queue spacing and moving
launch paths retain their physical coordinates and timing.

Spaceport solar panels retain 12 instances at 80X and above. As displayed panel
length decreases, their count increases inversely to preserve approximately the
same fraction of the station covered by panels, accounting for effective
station length (10,800 at 1X for a 110 km station). One InstancedMesh
shares geometry and material across the array; each panel follows the track's
local tangent. This affects rendering only.

Capture-track endpoint offsets are signed relative to the flight reference
point. At physical scale the sled lies wholly ahead of that point, so the rear
offset is negative and the reference finishes beyond the track end while the
sled body remains on the track. Clamping this offset to zero leaves a 30.25 m
gap in the Spaceport preset. Curvature bounds use the appropriate radial bound
for the sign of each offset; conservative heading clearance remains in place.

At 1X, displayed-track fitting now sizes the physical station from the capture
acceleration setting (80 m/s2 in the preset), the arrival mass, and the same
force applied to the empty sled. Required length is the sum of both acceleration
distances and the signed physical sled endpoint offsets. Effective length blends
linearly from that requirement to the configured station length at 80X, then
stays at the configured length through 100X. Capture acceleration is recomputed
from the blended length and displayed sled envelope, preserving equal force and
both endpoint fits. `spaceportEffectiveStationLength` reports the resulting
length; the configured length remains the 80X target. Panel count also follows
effective station length to preserve spacing on the shorter physical station.

The Spaceport camera starts with an analytic `initialTrackingAnchor` for launch
vehicle zero, full follow, and spacecraft-frame tracking. The initial target and
camera up are placed from that spacecraft frame. App initialization attaches the
anchor and seeds tracking before the first animation frame, with no aim, approach,
or capture tween. Startup does not wait for rendered-object discovery or a
simulated number-key action. The browser startup test uses
`spaceportStartupCamera.init.js` with the smoke harness's `--init` argument to
capture the pre-animation lock and check the first camera updates for rotation.
