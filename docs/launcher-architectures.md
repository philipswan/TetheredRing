# Launcher architectures

The Launcher controls include **Launcher architecture**. The shared rail remains the default; **New Zealand launcher (Ruapehu)** selects **Overhead sled / separate nut recovery**.

In the second architecture the sled and its rail sit above the vehicle. The adaptive nut uses the lower rail, follows the original ramp until forward drive reaches zero, then follows a gentle crest and descent into a level recovery tunnel. Its unloaded peak braking force equals the loaded train peak acceleration force: braking deceleration is launch acceleration multiplied by loaded train mass divided by nut mass. There is no deceleration cap. If the selected jerk prevents reaching that peak, the model reports the incompatible jerk setting rather than reducing the force. A short coast is included when necessary to finish the bend before stopping. Both braking transitions retain the configured nut jerk limit, and the existing electromagnetic section slows the nut to its stowing speed.

Recovered adaptive nuts stay on the lower rail in a fixed-length storage tube at the end of deceleration. Braking ends at the configured nut stowing speed (2 m/s by default), then each nut continues slowly to its own fixed slot and brakes to rest there. Slots fill from the far end toward the entrance; parked nuts do not move when another arrives. Only launches actually represented by the simulation are stored. Planned capacity follows launches per day and finite launch queues. The tube never grows during playback, launch spacing respects slow-stowing clearance, and further departures stop once the fixed slots are reserved. Storage length is included in the additional tunnel and track costs. There is no ramp-side rack, crane transfer, or sideways removal in this architecture.

The shared tube retains its nominal width. Its upper and lower semicircles follow the diverging paths, joined initially by straight sidewalls. Near the split the sidewalls curve inward to form a Y-junction, becoming two circular outlets when their centres are one nominal diameter apart. There is no spherical chamber. The vehicle branch tapers to the requested smaller radius, subject to clearance for the vehicle, overhead sled and rail.

Engineering Details shows the additional recovery tunnel, tube and lower track costs, the smaller ramp tunnel savings, and the Y-junction tunnel estimate. Costs use the existing per-metre rates with a simple 50% allowance for the short shared Y-junction. The junction is already included in ramp cost. Additional recovery infrastructure is included once in total launcher capital cost. Material and vacuum estimates also reflect the two branches.

Useful controls:

- `adaptiveNutStowingSpeed`: speed used for the deceleration-to-storage handoff and inline stowing, default 2 m/s.
- `launcherTubeOpacity`: rendered wall opacity, default 0.15; New Zealand uses 0.075. Panel joints and grazing-angle shading scale with this control.
- `launcherArchitecture`: 0 for shared rail; 1 for overhead sled and separate nut recovery.
- `launcherRampTubeRadiusFactor`: requested vehicle-branch radius relative to nominal radius, default 0.7; physical clearance sets a minimum.

Validation: `node --test tests/launcher/separateNutRecovery.test.mjs`. Browser integration: `node scripts/smoke.mjs --url-params "preset=newZealandLauncher" --steps tests/browser/separateNutRecovery.steps.mjs`.
