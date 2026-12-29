> `grapplerEngineering` now inspects the production planetary App/launcher in
> overhead-sled, separate-nut-recovery mode, using the shared digital-twin
> inspection camera with production screws enabled. `grapplerSubsystem` retains
> the isolated viewer and UI described below; only its architecture selection
> is explicitly set to overhead-sled / separate nut recovery.


# Grappler engineering estimate

Select **Grappler subsystem (isolated twin screws)** in the preset menu, or open
`/?preset=grapplerSubsystem`. This local-coordinate view needs no planet assets.
Each longitudinal slot has four magnetic pads (left/right screws, top/bottom),
twelve telescoping arms, four posts and twelve ball joints. Orbit, pan and zoom
with the mouse. The translucent central block is a schematic slice of the nut.
Hardware is drawn at its configured dimensions, **not** its estimated required sizes.

The view starts paused 0.1 s before horizontal forward acceleration ends, with
Hawaii's derived geometry and mass inputs.
Use the **Shot & video** playback controls and timeline to inspect the launch.
The shot timeline covers the first horizontal acceleration
through the nut's final ramp stop, including the electromagnetic braking tail.
Scrubbing pauses playback; reaching the end pauses automatically, and playing
again restarts at zero. **First grappler slot** selects slots numbered 1 through
the configured total; **nSlots** shows that many consecutive slots. Increasing
the count moves the first selection back if necessary to fit the whole group.
This display setting does not change the nut design, engagement or load sharing.
Orbit, zoom and pan remain available while paused or playing.

**Grappler sequencing mode** selects the Original, Original constant-rate, or
Scheduled flight-to-flight pad-motion algorithm used during launch playback.

The view follows the displayed slots' fixed nut anchors. A shared screw preview covers
the whole group plus one metre at each end, clipped at physical screw ends and split where
the number of thread starts changes. The initial linear-motor phase prepares the
pads without showing them as attached. After the 200 m/s electromagnetic handoff,
the pads park and the remaining screw leaves the preview window.

Playback uses the production ramp, jerk-limited braking, screw time law and
grappler pose planners, including lift, radial clearance, untwist, individual
flight transfers and the drive-to-braking face handoff. Its lightweight local
ramp uses the nominal launch site's ellipsoid radius and altitude rise; planetary
rotation and terrain-driven siting are omitted. It does not construct the planet
or propagate the spacecraft after release. This keeps local motion inspection
independent of downloaded planet assets.

Switch **View** to **Controlled load** to adjust speed, proper drive/braking
acceleration, engaged slot count and pad travel angle independently. These are
controlled operating points, not computed trajectory peaks. Arm and flight
material controls apply to both views and rebuild the solved preview when edited.
Playback reports the selected slot's instantaneous load, not a whole-launch
strength envelope. Green pads are attached; amber pads are detached.

## Shot controls

The **Shot & video** sidebar uses the same keyframes, timeline, shot files and
video-rendering controls as the main simulation. Its initial shot window runs
from launch zero until the nut stops at the end of the ramp. The initial playhead
is near the end of horizontal acceleration; importing a saved shot restores its
own window and time. Press **A** to add a camera
keyframe, **B** to switch between the free view and shot camera, **,** / **.** to
step one frame, and **Space** to play/pause. The shot playhead drives simulated
time; shot-camera playback locks mouse camera controls.

Shots save the first grappler slot, displayed slot count and launch/controlled-load settings as well
as engineering parameters. Camera world coordinates are local to this inspection
scene, following the selected slot's fixed nut anchors, not planetary coordinates.
Planet lighting and moving-object anchors from the full simulation are unavailable.
Shot playback and rendering can continue beyond launch end with the final pose
held fixed. Fixed-step capture rebuilds the model at each sampled launch time.
Recordings capture only the rendered canvas, not the sidebar or engineering HUD.

## Force arrows

Arrows originate at each pad: yellow shows the full force **on the pad**, red X
(rightward), green Y (forward), and blue Z (upward). Y is the signed drive/braking
thrust divided among the engaged pads. **Strength sizing remains X-Z only.**

All arrows use one fixed scale: the sampled maximum full pad force within the
most recently changed shot or chart time range maps to 2 m. The shot reference
includes actual engagement and its mapping from video time to simulation time.
Changing the shot window, chart range, or engineering parameters recomputes the
scale; a chart range drag recomputes it when the drag finishes. Scrubbing,
playback, displayed slots and controlled-load inputs keep that reference fixed.
Sampling includes window and phase boundaries and an interior grid with peak
refinement; it is not a guaranteed continuous peak. Controlled loads exceeding the sampled range peak are drawn
proportionally longer. A window without screw load reports that explicitly.

The bottom-right readout uses matching colors for the mean force magnitude and
mean absolute X/Y/Z components across all displayed pads, in kN. It averages
magnitudes, not signed vectors that would cancel across mirrored pads. Detached
or unloaded pads contribute zero. This readout is page UI and is not recorded.

## Pad-force chart

The XY chart starts enabled and covers the complete launch interval,
from the start of acceleration through the nut's final electromagnetic stop. It plots the
same mean pad-force magnitudes as the readout: total, X, Y and Z, in kN, with
matching colors and distinct line patterns. The electromagnetic tail remains
visible with zero screw-pad force. Times are seconds from launch zero.

The curves follow the first selected slot and **nSlots**, including zero load
while a displayed pad is detached or changing flight faces. Load sharing still
uses all installed engaged slots. These are sampled launch traces, including in
Controlled load view; they do not describe an independently chosen manual load.
Slot and engineering edits rebuild the history; scrubbing and playback only move
the time cursor. The plot uses a 512-interval grid over the full launch, another
512-interval grid over braking, and exact phase and handoff boundaries. Very short
grip transients can still fall between samples.

Use **Chart → Show chart**, **Curves…**, drag/resize handles, and **Fit full launch**
to adjust the view. Chart settings use the normal shot workflow:
**Apply chart settings to shot** saves preview changes to the shot's baseline.
The chart itself is rendered into videos; its editing controls are omitted.

Pad geometry uses the existing helical contours
with the isolated view's symmetric acceleration/braking faces.
The broad faces, radial edge walls and end caps have separate lighting normals
to keep the plate edges sharp. Curvature stays smooth within each surface,
including while blending between acceleration and braking faces.
The mounting shaft starts at the pad's outer-edge midplane and follows its actual
inner-to-outer width direction. Its joints share the pad's mirroring, rotation
and untwisting motion in both the isolated view and the main launcher. Strength
estimates use the same mounting frame, evaluated analytically when no mesh is needed.

## Shared flight profile

All launcher presets now use the reference figure's two-sided flight design,
including the isolated engineering view. Actual sizes come from derived
parameters, not the drawing's millimeter dimensions.

[`screwFlightProfile.js`](../src/launcher/screwFlightProfile.js)
models a unit-width radial strip supporting its own cumulative centrifugal load:

```text
N(r) = rho * omega^2 * integral[r,R](t(s) * s ds)
allowableStress = screwYieldStrength / screwEngineeringFactor
tipThickness = screwThreadThickness * screwThreadTaperRatio
k = rho * omega^2 / allowableStress
taperStart = sqrt(max(0, R^2 - 2/k))
t(r) = tipThickness * exp(k/2 * max(0, taperStart^2 - r^2))
```

The outer section retains constant tip thickness while it can carry that load.
Inside the load threshold, thickness increases toward the shaft so `N(r)/t(r)`
equals allowable stress. The load-derived taper is continuous but has a slope
change where it meets the constant-thickness section. Root thickness and outer
flat span are computed, not imposed; changing rotation or material recomputes
them. If the required taper enters the pad span, the view warns explicitly.

The existing main-launcher screw generator retains its lengthwise sampling, shaft
interior and flat end caps, with radial samples added to represent the curved taper.
Main-launcher pad placement and geometry share the isolated view's face contours
and extrusion. Material/rotation edits invalidate both screw and pad geometry;
worker builds receive serializable material inputs. Groove clearance and thread
start distances use the new thickness at the pad's inner radius.

Both faces are centered around the helix. Screw meshes, pad contact contours
and force arrows use that same profile. Pads also sample
the curved face if the load-derived taper reaches their contact span. Each pad
rib is extruded along its mid-span face normal, rather than offsetting each radial
sample independently, to avoid folds at the taper's slope discontinuity. The screw's
existing shaft-width limit is retained when small leads would project the root
wider than the shaft, with an explicit warning. This is a preliminary self-mass radial-strip estimate:
helical width variation, pad loads and detailed three-dimensional stresses are
not included.

## Loads

[`grapplerStrength.js`](../src/launcher/grapplerStrength.js) estimates loads per pad,
guided-member dimensions and installed component mass.
[`grapplerLoadSampling.js`](../src/launcher/grapplerLoadSampling.js) connects it to
the launcher's solved trajectory and actual launch-zero engagement masks.

- Drive thrust uses nut + sled + vehicle + payload + initial propellant mass.
- After detachment, brake thrust uses **only configured nut mass**.
- Proper actuator acceleration is used: gravity and rotational contributions to
  inertial deceleration are not charged to the grapplers.
- Thrust is divided equally among the pads **engaged on the required face**.
  A longitudinal slot has four pads. Free or face-transferring slots carry no load.
- With local lead ratio `q = speed / (2*pi*rps*contactRadius)`, the untapered
  interface's circumferential component is `F*q`, where `F` is the per-pad
  drive/brake thrust. The modeled 2D resultant is `abs(F*q)`; the forward
  component is intentionally omitted.
  Both symmetric faces also contribute the radial component derived from the
  shared centrifugal profile, including when a pad lies in the constant-thickness
  outer section. Main-launcher estimates and isolated force arrows use the same
  face normals.
- On drive, top pads are pulled away from the nut and bottom pads toward it;
  braking reverses the circumferential direction. Mirrored screws
  cancel transverse forces for symmetrical top/bottom engagement.

Engineering details prints separate sampled acceleration/deceleration pad-force
peaks, signed components, time, engaged slots, required arm radius and bending
moment. Sampling includes solver knots and a fixed grid. **It does not guarantee
continuous-time peak capture**, and covers launch zero, not every screw launch phase.
When a sampled nonzero load has no supporting grip, the estimate is explicitly
reported unavailable rather than inventing load sharing or a mass.

## Strength and mass assumptions

The current rendered arms and anchors are coplanar in the forward coordinate.
Their inability to carry forward thrust as ideal pin-ended links is outside this
2D estimate. The preliminary estimate retains **bending-resistant actuator
guides/base attachments** and equal X-Z vector sharing among a pad's three arms.
This load path needs mechanical
design and stiffness validation; the estimate is not an equilibrium/FEA solution.

Defaults are generic steel: density 7850 kg/m3, yield 690 MPa, Young's modulus
200 GPa and safety factor 2. These editable assumptions are not a material specification.
Arm lengths and joint coordinates are shared with the renderer through
[`grapplerArmGeometry.js`](../src/launcher/grapplerArmGeometry.js).

Each rod is a solid circular guided beam. Its base bending moment is transverse
force times actual pivot-to-anchor length. Sizing checks:

- combined axial + bending normal stress and transverse shear using von Mises;
- compressive Euler buckling with conservative effective-length factor `K=1`;
- the pad post as a guided beam carrying the full pad load.

For each corresponding member, maxima of axial load magnitude, compressive load,
transverse load and extension over both phases form a conservative installed
envelope. Strength-sizing happens once on that envelope, which may combine loads
that never occur simultaneously. Rod mass is `rho*A*L`.
The actuator housing is approximated as a full-length annulus with bore equal
to rod radius and outer radius twice that radius: rod plus housing is four times
the full-extension rod mass. This is a geometric allowance, **not** a hydraulic
pressure-vessel design. Ball joints are three solid configured-radius spheres per
pad; magnetic plates use their configured thickness and nominal contact strip
area, at the assumed steel density. These items have not been strength-sized.

Outputs distinguish **kg/pad**, **kg/four-pad slot**, and all-slot component mass.
They exclude nut body, guide reinforcement, joint sockets, hydraulics, fluid,
magnet windings, cabling, bearings, cooling, forward/backward loads, fatigue, impact, pad inertia during
hops, and detailed load-path moments. Do not treat the estimate as a certified
design, a complete nut mass, or an optimized minimum. It never overwrites
`launcherAdaptiveNutMass` or recursively re-sizes the nut.

## Validation

The browser check verifies all nine contact ribs on every pad against the selected
screw flight face, within 0.05 mm, for both phases, mirrored screws and multiple
travel angles and speeds. It also checks force directions and mouse navigation.
Front/back-culling checks verify both ends of both mirrored screws face outward.
Worker-generated main-launcher geometry is compared with synchronous geometry.
Geometry tests check outward triangle winding on the screw's flight faces, shaft,
tips and end caps, and on both pad faces, radial edges and end caps.
Screw end caps retain planar surfaces and separate axial lighting normals, keeping
the cut ends flat with a sharp edge against the side walls.
Main-launcher tests cover every preset's material/profile inputs, material-change
invalidation, both pad contact faces (0.05 mm tolerance), and solid/hollow end caps.

PowerShell:

```powershell
node --test tests\launcher\grapplerStrength.test.mjs tests\launcher\grapplerEngineeringProfile.test.mjs
node scripts\smoke.mjs --url-params "preset=grapplerSubsystem" --wait 2 --steps tests\launcher\grapplerEngineering.steps.mjs --out grappler.png
node --test tests\launcher\grapplerPlaybackClock.test.mjs tests\launcher\grapplerLaunchPlayback.test.mjs tests\launcher\grapplerPlaybackGeometry.test.mjs
node scripts\smoke.mjs --url-params "preset=grapplerSubsystem" --wait 2 --steps tests\launcher\grapplerPlayback.steps.mjs --out grappler-playback.png
```

POSIX:

```sh
node --test tests/launcher/grapplerStrength.test.mjs tests/launcher/grapplerEngineeringProfile.test.mjs
node scripts/smoke.mjs --url-params "preset=grapplerSubsystem" --wait 2 --steps tests/launcher/grapplerEngineering.steps.mjs --out grappler.png
node --test tests/launcher/grapplerPlaybackClock.test.mjs tests/launcher/grapplerLaunchPlayback.test.mjs tests/launcher/grapplerPlaybackGeometry.test.mjs
node scripts/smoke.mjs --url-params "preset=grapplerSubsystem" --wait 2 --steps tests/launcher/grapplerPlayback.steps.mjs --out grappler-playback.png
```

Mode-change responsiveness diagnostic (includes deferred force-history sampling):

```sh
node scripts/smoke.mjs --url-params "preset=grapplerSubsystem" --wait 1 --steps tests/launcher/grapplerModeResponsiveness.steps.mjs --out smoke-grappler-modes.png
```

This checks Original, Constant rate, and Scheduled twice, waits for force history,
scrubs acceleration and braking, and checks that animation frames resume. Each
operation has a 15-second deadline outside the page, so a blocked main thread
cannot prevent the timeout from firing. A timeout terminates the evaluation,
prints CPU hotspots, and fails the smoke run.

Investigation on 2026-11-21 reproduced synchronous mode-change stalls. Original
and Constant rate took approximately 5.5–9.2 seconds across two runs including
force history in headless Chrome. Scheduled exceeded the browser diagnostic's
15-second deadline, and the diagnostic terminated it and printed CPU hotspots.
A separate bounded Node diagnostic still had
Scheduled in its first pose's low-speed opportunity scan after 60 seconds.
The blocking path is `parametersChanged` -> `sampleGrapplerPeakForce` ->
`launch.atTime` -> scheduled `pose` -> `joinMoves` -> `plannedHolds` ->
`lowSpeedGrips`. The latter scans the entire launch grid, generating placement
information for every grappler, before the first pose returns. CPU sampling
identified `generatePlacementInfo`, `profilePadOffset`, `profilePadNormal`, and
`screwProfileFaceAngle` among the main costs. Force history also samples poses
synchronously in a timeout callback; the timeout delays work but does not move
it off the UI thread. These observations establish expensive synchronous work,
not an infinite-loop diagnosis. Timings depend on the machine and concurrent load.
The existing playback smoke test only switched Original and Constant rate and
did not wait for force-history completion, so it missed this path.

A subsequent size comparison isolated a major input change: with Hawaii parameters,
auto-sizing derives a 219.71 m nut with 704 grapplers from the configured 20 m / 64
grapplers. `ParameterStore.derive` scales the count to preserve grappler spacing.
With the same current planner and trajectory, disabling auto-sizing produced the
first Scheduled pose in about 3.5 seconds (20 m, 64 grapplers); enabling it exceeded
a 15-second bound (219.71 m, 704 grapplers). Thus increased grappler count is a
confirmed contributor, beyond the isolated view's unconditional sampling trigger.
This comparison does not measure the larger plan's eventual completion time.

### Background Scheduled plan builds

The isolated grappler view builds Scheduled plans in a dedicated module worker.
A progress bar reports grip discovery, lattice planning, handovers, and playback
preparation. The current model remains visible and can be orbited during the build.
Parameter or mode changes terminate the old worker; late results cannot replace the
new scene. Errors remain visible and never fall back to synchronous planning.

The worker compiles the production planner's final motions into compact per-slot
records. The main thread uses those records with the existing continuous pose
calculation, preserving hop timing and random seeking. Scheduled force-scale and
force-history sampling also run in the worker. Recording tracks build and sampling
promises through PendingWork so captures wait for the completed data.

```sh
node --test tests/launcher/grapplerCompiledPlan.test.mjs tests/launcher/grapplerPlanBuilder.test.mjs
node scripts/smoke.mjs --url-params "preset=grapplerSubsystem" --wait 1 --steps tests/launcher/grapplerPlanBuild.steps.mjs --out smoke-grappler-plan.png
```

The browser check completes a 64-grappler plan, checks animation frames and timer
heartbeats during the build, compares transferred playback with worker force
history, and cancels a full 704-grappler build by changing mode. The repeated-mode
responsiveness diagnostic above now uses the 64-grappler configuration and awaits
background build readiness before checking the chart and scrubbing. The earlier
stall timings document behavior before background planning was introduced.

### Grip-linking candidate cache

Low-speed linking caches the eligible grip opportunities for each requested grid
time. Those candidates depend only on the fixed opportunity intervals and landing
eligibility, so the same lists can be reused across layers and expanded planning
horizons. Busy-slot checks still run on every attempt, and candidate order retains
the original tie-breaking. The cache is lazy and local to one plan build; it is
released after low-speed planning returns.

Regression fixtures captured from the uncached planner compare complete grips,
join times, handover, and support guarantees, including a growing planning horizon.
Run them with `node --test tests/launcher/grapplerLowSpeed.test.mjs`.
A 256-grappler, 24-second synthetic linking benchmark decreased from 19.8 seconds
to 8.4 seconds (about 2.4x) with identical complete-plan hashes. This measures the
linking algorithm, not total launch setup or rendering time.
On the Hawaii trajectory with auto-sizing disabled, linking decreased from 6.6 s
to 1.3 s for 64 grapplers (20 m), and from 17.9 s to 6.0 s for 128 grapplers
(40 m, preserving spacing). Complete low-speed plan hashes matched the uncached
planner in both comparisons. These are representative wall-clock measurements;
the full 704-grappler build speedup was not measured by this comparison.

### Scheduled support through a run with no permanent lattice handover

The lattice's minimum support over the remainder of a launch can be zero during
braking or screw exit. In that case no permanent handover from low-speed chains
exists. Previously, exhausting the handover search discarded those chains and
returned an empty grip plan, parking every Scheduled grappler for the entire run.
The planner now retains the chains through their natural ends. Its support bound
is the rolling minimum over the preceding hop, which can fall as grips end; it
does not claim support after screw exit. Successful permanent handovers retain
the existing scheduling behavior.

`grapplerScheduledSupport.test.mjs` covers that no-handover case and actual Hawaii
playback. The background-build browser test now requires attached displayed pads,
positive acceleration support, and nonzero peak/chart forces in addition to
worker/main-thread agreement. Matching two zero-force traces is no longer enough.

Verification follow-up (2026-11-22): 47 targeted planner, playback, force, and worker
tests passed, including the long-horizon no-handover regression. The full 704-slot
browser check did not complete within its five-minute limit: at 303 seconds it
was still linking layer 341 / 704, with no worker error and an advancing UI
heartbeat. This is a failed completion/time-limit check, not confirmation of the
full-size plan's engagement or force history. Those remain unverified at 704 slots.

Quarter-mass follow-up (2026-11-22): reducing the spacecraft dry, payload, and
propellant masses to 25% (27,939.74 kg total to 6,984.94 kg), while keeping sled
and nut mass unchanged and auto-sizing enabled, reduced the nut from 219.71 m /
704 grapplers to 101.48 m / 326 grapplers. The browser build completed within the
five-minute bound, observed ready at approximately 235 seconds. Acceleration
samples at 20, 60, 100, and 137.42 seconds had 89, 294, 313, and 315 engaged slots.
The peak force was positive (1,048,211 N), chart history was nonzero, pads released
after screw exit, and random seeking was deterministic. The test restored the
original three mass inputs, sequencing mode, 219.71 m nut length, and 704-grappler
count and asserted exact agreement with its baseline. Project mass defaults were
not changed. This passes the reduced-mass case; it does not replace the earlier
full-mass timeout result.

```sh
node scripts/smoke.mjs --url-params preset=grapplerSubsystem --wait 1 --steps tests/launcher/grapplerReducedMass.steps.mjs --out smoke-grappler-quarter-mass.png
```
