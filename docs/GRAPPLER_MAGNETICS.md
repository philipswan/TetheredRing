# Grappler pole geometry, magnetic force and screw torque

The pad has two active pole faces, one radially inward and one radially outward,
joined through a common magnetic circuit. The radial gap between the poles does
not contribute attractive force. All dimensions and engineering calculations use
physical metres; display exaggeration does not enter this model.

## Source and the factor of two

G. Schweitzer, *Active magnetic bearings – chances and limitations* (2002),
Figure 4 and equations (4)–(5), PDF pages 2–3, filename
`AMB-chances_and_limit.pdf`:
[original author-hosted PDF](http://www.mcgs.ch/web-content/AMB-chances_and_limit.pdf),
[CiteSeer copy](https://citeseerx.ist.psu.edu/document?doi=0f919a0ed93e4128e007efa1ed0c845bcd34c1f8&repid=rep1&type=pdf).

The paper's area `Aa` is the face area of **one** pole. It explicitly counts the
two air gaps with `Va = 2 s Aa`, giving the combined attraction
`F = B² Aa / μ0`. Using the total working face area `A = 2 Aa` gives
`F = B² A / (2 μ0)`. The previous code used the single-pole equation with total
contact area and therefore doubled predicted pressure. At 1 T, the corrected
pressure is 397,887.36 Pa, or approximately 0.398 MPa.

## Terms and design inputs

| Term | Definition |
| --- | --- |
| `a`, pad inner radius | Screw shaft outer radius + shaft-to-pad radial clearance. |
| `b`, pad outer radius | Screw flight outer radius. |
| `rm`, reference radius | `(a + b) / 2`; the radius used to measure pad arc length. |
| `g`, inter-pole gap | `adaptiveNutGrapplerInterPoleGap`, a radial nonmagnetic separation. Default 0.01 m is a design assumption. |
| `f`, inner-pole area fraction | `adaptiveNutGrapplerInnerPoleAreaFraction`, inner pole's share of both active face areas. Default 0.5. |
| `c`, pole split radius | Solved so the true helical face areas have the requested fraction `f`. |
| Inner pole radial bounds | `a` to `c − g/2`; width `c − g/2 − a`. |
| Outer pole radial bounds | `c + g/2` to `b`; width `b − c − g/2`. |
| `h`, screw lead | Axial advance per radian `v/ω`, in m/rad; a complete turn advances `2πh`. |
| `ℓ`, reference arc length | Length measured along the helix at `rm`, rather than axial overlap. |

The split is solved at the configured exit speed and screw angular speed
`ω = screwMaxTipSpeed / b`. The resulting radial boundaries describe fixed
hardware. `grapplerMagneticForces` can evaluate those same boundaries at other
operating leads without changing the split. Equal face areas usually require
slightly different radial widths, because the outer helix is longer.

## Shared flux and radial force integration

The two poles carry equal flux `Φ = Bi Ai = Bo Ao`. The configured usable field
(`flightSaturationFluxDensity × magneticFluxDensityPortion`) is interpreted as the
maximum ideal normal gap field at either pole. Set
`Φ = B_limit min(Ai, Ao)` and calculate each pole's own `B` and pressure
`p = B²/(2 μ0)`. Thus an unequal-area design reduces the field at the larger
pole instead of demanding extra flux beyond the smaller pole's limit.

For an ideal helicoid, with `S = sqrt(h² + rm²)`, a radial strip has:

```text
dA             = (ℓ/S) sqrt(h² + r²) dr
dF_axial       = (ℓ/S) p r dr
dF_tangential  = (ℓ/S) p h dr
dT_screw       = r dF_tangential = (ℓ/S) p h r dr
```

Integrate across each pole's radial bounds. The two poles generally exert
different torques, even with equal face areas and equal normal attractions.
Their torques add; reversing field polarity does not reverse magnetic attraction.
For either pole and their sum, `T = h F_axial`, so `T ω = F_axial v`.
The total demanded torque already obeyed this power identity in the previous
mid-radius calculation. This change resolves its radial allocation and computes
the magnetic capacity and tangential force from the pole faces themselves.

## Sizing and reported quantities

`adaptiveNutEngineering(params, specs, forwardForce)` takes the launch train's
**axial thrust**. It sizes total reference arc length so all contact strips
together supply that thrust. `launcherGrapplerTotalContactFlights` counts
longitudinal contact strips (`screws × contacted flights per screw`), each
subdivided into `adaptiveNutNumGrapplers` individual pads.

The legacy `grapplerPadContactLength` is the required complete strip/reference arc
length used to size the nut. `grapplerPadReferenceArcLength` uses the installed
grappler-strip length divided by pad count, including when automatic sizing is off.
`grapplerInnerPole…` and `grapplerOuterPole…` specs report radial bounds, widths,
actual face area per pad, flux density, and normal, axial, tangential and torque
capacity per installed pad. Separate `Required…PerPad` values allocate the demanded
load to those pads; `RequiredFluxDensity` can exceed the configured field limit if
the installed pad is undersized. `launcherGrapplerAxialForceCapacity` and
`launcherGrapplerMagneticLoadFraction` compare configured capacity with demand;
a fraction above 1 indicates insufficient ideal magnetic capacity.
`maxTorqueOnEachScrew` sums both poles' demanded torques across the pads and
contacted flights on one screw. The twin screws' torque magnitudes are equal;
their rotation directions differ.

With zero field or disabled contact counts there is no finite required length for
positive thrust. Sizing reports infinity and zero installed capacity, preserving
the parameter store's existing behavior of retaining configured nut dimensions.
Legacy presets whose shaft clearance leaves no room for two pole faces likewise
report zero capacity and `launcherGrapplerPoleLayoutValid = 0`. They retain their
configured dimensions, and undefined per-pole results are omitted.

The pad renderer normalizes helical arc length to one full grappler spacing.
Its `adaptiveNutBetweenGrapplerFactor` cancels during that normalization, so it
must not be applied again as a contact-area multiplier. The reference radius in
that normalization uses the actual pad's inner and outer radii.

The initial model assumes full engagement, uniform normal field within each pole,
and an ideal untapered helical contact face. Coil excitation, leakage, fringing,
return-path saturation, flight taper and instantaneous disengagement during
handoffs require further analysis. The configured field is an input assumption,
not a verified magnet design. The existing solid pad mesh represents its backing;
the two pole regions and gap define the active magnetic surface in engineering.

## Verification

PowerShell or POSIX, from the repository root:

```text
node --test tests/launcher/grapplerMagnetics.test.mjs tests/launcher/grapplerMagneticSizing.test.mjs tests/launcher/adaptiveNutEngineering.test.mjs
```

Checks include absolute magnetic pressure, the paper's two-pole area convention,
independent numerical surface integration, equal series flux, fixed hardware at
different operating speeds, per-pole torque and power balance, and automatic nut
sizing.
