# Launcher terrain analysis

Press **7** to print 1024 data rows (plus a header), evenly spaced including both endpoints. The CSV columns are `Ground Track Distance (m)`, `Terrain Alt (m)`, `Launch Tube Alt (m)`, and `Recovery Tube Alt (m), Launch Tube Cost (USD/m), Recovery Tube Cost (USD/m)`. All values are metres; altitudes are above the model's sea-level datum. Rows share a common ground-distance grid, starting 100 km before the ramp (negative distances, clipped to the available acceleration path) and extending to the furthest tube endpoint. A tube column is blank beyond that tube's endpoint. The ground trace follows the furthest-reaching route. There are no metadata columns.

`await window.tetheredRing.app.analyseLauncherTerrain()` also returns the detailed physical profiles used internally for construction costs. The separate architecture includes recovery through its physical storage extension; the original architecture leaves the recovery column blank. Visual exaggeration and camera LOD do not change the data.

The returned internal profiles retain source, sample spacing, bit depth and terrain-clearance metadata. Route station spacing defaults to 100 m; this does not increase the source's native resolution.

## New Zealand source audit

This checkout has `textures/DisplacementMaps/24x12/HR/earth_HR_24x12_23x8.png`: 8192 x 8192, 16-bit, covering 165–180 E and 45–30 S (about 204 m north/south, about 158 m east/west near Ruapehu). The standard `assets/new_zealand` regional bake uses these sources. There is no local `additional_earth_imagery/sources/nz_elevation_8m.tif`, so the runtime cannot claim 8 m LINZ terrain resolution.

`python -m tools.bake_new_zealand_assets --jobs 2` produces standard Planet2 KTX2 imagery and 256-square u16 cubed-sphere height grids. Engineering uses `Planet.sampleEngineeringTerrain` -> `fixedTerrainSample`, the same asset set used for rendering, with camera-independent, unexaggerated heights and no procedural relief. There is no separate runtime engineering dataset. The legacy scale is 6400 m per full unsigned range; ocean fill code 9310 is calibrated to sea level. Offshore samples retain the existing global bathymetry. The source's original vertical datum and survey accuracy are not independently established; these remain legacy elevations, not a surveyed DEM.

Before retiring the custom elevation chunks, 5,722 positions along both NZ tube routes and a Ruapehu grid were compared against the original native-pixel sampler. All positions had compatible height data. Native-land comparison errors along the launch/recovery routes had approximately 0.064 m medians, 95th percentiles below 1.73 m, and maxima below 8.32 m. These measure resampling differences, not absolute terrain accuracy.

The constant ocean fill contains no bathymetry. Those samples fall back to the deepest available global height tile (GMTED/GEBCO in the current Earth assets), explicitly reporting its lower resolution. All requests load their data asynchronously rather than using only resident display tiles. Missing data remains `unknown`.

## Construction estimate

Only ramp and nut-recovery spans are classified for tunneling/piers; EET support retains its separate ring/fan model. Shared ramp/Y costs remain assigned to the ramp, so the recovery estimate starts at the completed fork. Any part of the tube envelope intersecting terrain is assigned tunneling; linear interpolation estimates crossings between stations. Unclassified lengths keep a visible provisional tunneling allowance.

Above-water land spans retain a static hollow-steel pier sizing estimate; costs use the configured raw steel price, without manufacturing, foundation or installation multipliers. Submerged spans use the existing shared ring-tether fork topology and bathymetry at both laterally offset anchors.

DM20 line sizing uses the Marlow D12+ DM20 2023 datasheet: density 970 kg/m3, a 20 mm reference rope mass of 0.24 kg/m and minimum spliced breaking load of 322 kN. This supplies effective fibre-area strength and nominal-diameter packing. The custom force-density solver was removed. `MooringCables.branches` supplies the fork geometry through the unchanged ring functions `curveForkTree` and `forkedTether`. Sizing uses the ring's constant-stress area rule (tension / allowable stress) and its existing fork-angle correction (branch length / unbranched arc length). A small optional constant-stress mode in the existing mooring catenary function uses the ring's Eq. 10 with effective density (970 - 1025 kg/m3), which gives the upward buoyant bow. The engineering factor is 2. The ring's `TetherGeometry` and shared fork functions are not modified. The line-material price is the user-approved $55/kg, applied once to the integrated physical mass. See `src/launcher/dm20Moorings.js` for the source link and calculation. The published short-term spliced strength is the sizing basis; no service-life or temperature-dependent creep lifetime is claimed.

The buoyancy calculation uses the tube's outer displaced area and subtracts installed tube/track hardware and residual air mass. Section bills of material provide the fixed mass per metre. Moving launch trains are excluded from maximum static uplift: they reduce it while present. Horizontal tubes, the ramp, and the separate recovery tube each have their own line mass, length, diameter and cost rows. The 7-key CSV remains six columns and 1024 data rows.

Seabed anchor structures and the factory have not been cost estimated; capital totals explicitly exclude them. Missing or unsuitable anchor bathymetry and nonbuoyant marine spans are reported rather than assigned fabricated support costs. No manufacturing multiplier is applied to rails, screws, brackets, tube walls or braking guideways. The previously agreed EET fuselage cost proxy and existing purchased-equipment unit prices remain in use.


### Submerged reinforced-concrete walls

`launcherSubmergedTubeMassRatio` defaults to 0.95: loaded tube/hardware/air plus train mass divided by the seawater displaced by the final outside shape. The existing bore, steel shell and liner are preserved; an additional outer jacket supplies the required mass. `launcherSubmergedTubeSteelVolumeFraction` is 0.02 (steel replaces 2% of concrete volume). The model uses the existing concrete and tube-steel density/price parameters, with no manufacturing allowance. The old internal-ballast uplift-reduction setting has been replaced by this mass ratio.

`submergedTubeWall.js` sizes the jacket including its additional displaced seawater, using an analytic circular solution for fully immersed tubes and the existing submerged-section geometry for partial immersion and fork sections. Rendering has inner and outer surfaces and annular faces. The recovery hemispherical end cap also has an outer shell; its jacket volume is included in recovery materials. `tubeWallSizing.js` supplies the same regional installed hardware masses to the mesh and terrain envelope. `tubeConcreteInventory.js` integrates jackets along underwater spans independently of mooring station spacing, so increasing anchor count does not add concrete twice. Engineering Details reports concrete mass, reinforcing-steel mass, composite volume and material cost, included once in the respective capital totals. Jackets are not applied on bodies without an ocean. This is buoyancy sizing; pressure, cracking, reinforcement layout and buckling design remain separate engineering work.


### Loaded buoyancy, section costs and above-grade steel trusses

Wall sizing uses the static launch train load over its unexaggerated occupied footprint, rather than spreading one train over a kilometre or the entire launcher. The common tube carries vehicle, sled and nut; after the fork, the launch tube carries vehicle/sled and recovery carries the nut. The default loaded mass ratio is 0.95. Mooring loads use the empty tube with the same jacket, so the train's stabilising weight is absent. Infeasible loaded targets are retained as diagnostics.

Default Engineering Details output groups physical environments: Submerged Acceleration/Ramp/Recovery Section, Underground Ramp/Recovery Section, and Above Grade Ramp/Recovery Section. Each nonempty group starts with its measured length. Zero diagnostics, rope diameter ranges and the previous capital-cost parenthetical are omitted. Full diagnostics remain available with `genLauncherSpecs(...,{diagnostics:true})`. Sub-metre lengths use millimetres when printed in the generic table.

Above-grade support is the user-requested braced steel truss trestle, replacing the earlier generic pier assumption. `aboveGradeTruss.js` returns the exact member list used by rendering and costing: four tubular legs, horizontal ties, and X braces. Width is at least the tube diameter and by default 0.15 times the height. The preliminary sizing checks member yield, bay Euler buckling and global cantilever Euler buckling, using configurable 250 MPa yield, 200 GPa modulus and factor 2. The load includes installed hardware gravity plus train gravity and the configured peak upward ramp acceleration. All members use the selected conservative section. Material cost is the configured raw rail-steel price times inventory mass. Foundation, joint, corrosion-protection, wind/seismic and installation costs are not estimated. This is a screening design, not a completed structural design.

The "7" export keeps 1024 data rows and now includes `Launch Tube Cost (USD/m)` and `Recovery Tube Cost (USD/m)`. Rates are per physical tube metre, positioned against the common ground-track distance. They use the same shell, hardware, jacket, mooring-fan and truss-member inventory as the capital calculation, with the existing tunnel-rate function on buried spans and the EET model's average rate on the EET. The common fork tube is charged once to launch; the recovery cost column is blank before the separate recovery tube starts and beyond its endpoint. The quiet cost-only path avoids the unrelated grappler strength sampling and extra console output.

### Material screening

`scripts/compare-submerged-materials.mjs` evaluates saved live-model snapshots with the existing mooring solver and wall inventory. It keeps production material defaults unchanged. The 40% dense-rock substitution cases are volume-replacement sensitivities of the existing concrete matrix, not qualified structural mixes; reinforcement remains 2% of composite volume. Basalt's $18.50/t screening price is the USGS 2025 US average crushed-stone plant value, not a local delivered quote. Slag and magnetite results are break-even purchase prices, not assumed supplier prices.

Reference properties: [FHWA aggregate densities](https://highways.dot.gov/sites/fhwa.dot.gov/files/FHWA-HRT-04-127.pdf), [FHWA steel slag properties and expansion](https://www.fhwa.dot.gov/publications/research/infrastructure/pavements/97148/059.cfm), [LKAB heavyweight concrete](https://www.lkabminerals.com/product-application/high-density-concrete/), [USGS 2026 commodity summaries](https://pubs.usgs.gov/periodicals/mcs2026/mcs2026.pdf), [ABS indicative offshore-rope comparison](https://ww2.eagle.org/content/dam/eagle/rules-and-guides/archives/offshore/90_fiberrope/fiber_rope_gn_e-feb14.pdf), and [Bekaert offshore rope data](https://www.bekaert.com/content/dam/bridon-bekaert/en/product-catalog/pdfs/brochures/Offshore%20Energy%20-%20Bekaert2024.pdf). ABS's rope values are screening data, not design-rated specifications. Price ceilings include cable self-weight/buoyancy and the common fork geometry; procurement, stiffness, creep, fatigue, corrosion and termination performance still need confirmation. Factory capital remains unestimated, as requested.


## Compact bores and marine nut recovery

In the separate recovery architecture, equal-force braking no longer waits for the submerged recovery section. Only the coast needed to finish the recovery bend is retained. Terrain sampling still locates marine tube transitions, but does not extend the braking path. Deceleration screws and their supporting brackets follow the resulting braking interval.

The ramp's circular bore is fitted around the existing sled geometry and vehicle hull; the nut bore is fitted around its body and extended grappler envelope. Their centres may shift vertically relative to the fixed rail paths. `launcherRampTubeClearance` defaults to 0.25 m for the ramp; `launcherTunnelClearance` retains 0.5 m for the nut and grapplers, measured past the hardware, including allowance for the inward-projecting wall ribs. Rib width scales with bore radius. The ramp radius factor remains an optional minimum bore radius rather than overriding hardware clearance. Physical diameters, excavation, shell quantities and the "7" profile use the same radius functions as rendering and brackets. Display exaggeration does not change their engineering values.

Smooth diameter and centre couplings connect the shared fork to compact branches, the compact ramp to the configured EET diameter, and the nut tunnel to the full submerged braking tube. Recovery storage and its paired downrange pretension cables follow the fixed end of the recovery path. The end cables reuse the entrance AnchorCables implementation, including its 5-degree scope and terrain sampling; their structural loads and cost have not been estimated.


Submerged ramp compression support reuses the steel trestle member model. It
uses peak positive proper normal acceleration from the ramp motion solver over
each support span and the physical train line mass. It takes no credit for
buoyancy reducing compression demand; moorings remain responsible for uplift.
Submerged trestle cost is five times steel material cost, an explicit underwater
construction allowance. Above-grade trestles retain raw material cost. The
simplified braced towers and deck trusses follow the arrangement of the
[Lethbridge Viaduct](https://legacy.csce.ca/en/historic-site/lethbridge-viaduct/),
not a detailed reproduction or a completed foundation/wave-load design.
Rendering uses six-sided instanced members; exaggeration changes only their
presentation and leaves the physical inventory and cost unchanged.

`?preset=bracketEngineering` is an orthographic inspection camera into the
launcher's existing digital twin. It renders App's actual scene and the actual
active launcher objects; it does not build or clone a separate inspection train.
The normal App step performs component placement and grappler animation.
The existing Shot & Video panel controls that same simulation clock, playback,
keyframes, screenshots and recording. The default inspection view looks backward
along the route.
Rendering layers show the existing brackets and launch train components only.
The bracket renderer filters its existing instances to a default 500 m radius;
its engineering inventory is untouched.

The right-half control panel selects the actual vehicle, sled or adaptive nut
(first launch). Position, Start Position and End Position now represent simulation
time in seconds. Distance Between is a 0-1 interpolation of those time endpoints;
Position scrubs the same ShotController clock as the red timeline playhead.
The camera follows the selected component through the normal camera controller.
Its orbit target is offset onto the component's current supercurve; the camera
can orbit normally around that target. The image remains in the left half.
Go To scrubs to the selected component's closest approach to the chosen facility.

Inspection orbit rotation is five times less sensitive than the normal controls;
classic OrbitControls damping is 0.15 for faster settling after release. Pan and
zoom are slower too. Reset orbit orientation takes 1.2 seconds and restores the
starting quaternion in the tracked component's frame, preserving orbit distance,
zoom and simulation time. Pointer input interrupts the reset.

All three position sliders use the same absolute simulation-time scale. Position
is clamped to Start Position <= Position <= End Position. Changing an endpoint
preserves the current simulation time unless clamping is necessary; only editing
Distance Between blends the endpoints. The existing bottom-right Copy view button
also saves the selected component, time range, orthographic span and zoom in the
view link so the inspection can be reopened.

Inspection tracking uses full object-frame follow (trackingMode 1, trackingFollow
1). The camera is carried by the actual component centre and full orientation,
including roll; the orbit target alone is projected onto its current supercurve.
Projecting that target never translates the camera. This preset also permits the
smart camera below terrain, so tunnel inspection does not lift it to the surface.

Ground-tube sizing now uses centred train offsets (vehicle, sled, nut and screw
reference centres at z=0; the lower rail retains its relative -2.5 m placement).
In overhead mode, Fit ground tubes to train clearance derives the acceleration
and marine-recovery bore from the existing component geometry and grappler
clearance, including the inward rib. The manual radius is used when that fit is
disabled. EET diameter is unchanged by this ground-tube fit.

The vehicle retains its original three-fin orientation. The production overhead
sled has a continuous longitudinal slot sized from the top fin's thickness and
tip radius, with the existing construction clearance. If a larger vehicle needs
it, the upper rail rises to retain material between the slot and rail pocket.
The adaptive nut continues to use the lower-rail section. Ramp bore fitting uses
the actual slotted sled and original fin envelope, with radius/centre couplings
still provided by the existing tube and bracket family. Physical bore dimensions
also drive excavation, wall, ballast and material costs; visual exaggeration
never enters that sizing. The slot also reduces the physical sled drag area.

Bracket engineering exposes Site (Hawaii/Mauna Kea or New Zealand/Ruapehu) and
Target destination (Mars or LEO). Load configuration reloads the actual digital
twin so the ring location, terrain interests, launcher and mission are built for
that selection together. Default Hawaii is the existing Mars preset; default
New Zealand is its existing 7,640 m/s, 200 km-orbit configuration, now explicitly
labelled LEO. Alternate missions reuse toAFromBLauncherArchitecture's mission
outputs while retaining the site's hardware and ramp terrain fit. Copy view
records the loaded configuration, even if new dropdown selections are pending.
Configurations can also be opened with site=hawaii or site=newZealand and
destination=Mars or destination=leo in the bracketEngineering URL.

Mooring attachments use a fixed along-track pitch: `launcherMassDriverMooringSpacing / 2**launcherMassDriverMooringForkLevels` (62.5 m by default). Local cable length reduces the number of consecutive attachments in a fan by powers of two, down to one attachment with zero forks. Attachment positions do not move or become denser in shallow water. Rendering and engineering share this grid and fan-layout function.

Anchor visuals use six-sided cylinders with a common 40 m length, buried 32 m into the sampled seabed and showing an 8 m head. Their width varies to preserve volume proportional to attachment count; cable endpoints meet the exposed top face. These visual dimensions are not a structural anchor design or an anchor material cost estimate.

Anchor diameters are one quarter of the original 20 m reference and length is doubled, so volume is one eighth of that reference and remains proportional to attachment count. The portal-face mooring/anchor pair is omitted from rendering while retained as the portal positioning reference.

Portal bodies are 25% longer than their terrain-fitted minimum, with rear-face cover rechecked. Trestle tower legs taper toward the unchanged deck width, with a preliminary 1:12 batter on each side in both horizontal axes. Inclined leg length enters the existing buckling check, and the same tapered member inventory supplies render geometry and steel quantities.

Trestle caps follow the actual tube tangent while tower axes remain geodetically vertical. Top width is the physical tube outer diameter; height-driven width applies to the foundation footprint. Four hexagonal concrete foundation cylinders use the same fixed-ground sampler as the anchors. Their heads sit above their individual terrain elevations; vertical steel foot extensions meet a level bracing ring above the highest sampled ground. Foundation concrete quantities/costs have not been sized. Physical steel lengths, slope, taper and foot extensions enter the shared material inventory; visual exaggeration does not change those quantities.
