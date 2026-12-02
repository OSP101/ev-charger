# แวะชาร์จ — visual system

Mobile-first Thai trip utility. The approved task is preparing a NETA V for a long M6 segment; the homepage requests location and gives five nearest charging stations. Three equal primary tabs separate discovery, battery-based itinerary planning, and pre-motorway preparation.

- Operate mode: plain Thai, direct actions, real source data, explicit unknown/stale states. No decorative photos, downloaded fonts or automatic map loading.
- Light daylight surface `#f5f6f2`, white work surfaces, forest green `#174e43` for the motorway plan, lime `#e3f18a` for its target and action. Muted ink `#61716b`, amber for uncertainty and red for unreachable estimates.
- Tahoma / platform Thai fonts honor the user's bandwidth priority. Tabular numeric battery/distance/cost readings. One consistent authored SVG stroke icon set.
- Desktop sidebar with two-column trip workspace. Mobile bottom navigation with three primary tasks and two secondary tools. The default reading sequence is current battery/location → three task tabs → five nearest stations with direct navigation/check-in actions. Battery planning and M6 preparation each have their own panel.
- 12–16px surface radii, 46px principal controls, restrained borders and no shadows outside the protected-focus dialog. Station lists use dividers, not separate decorative cards.
- Native dialog is a bottom sheet on phones for station details and recording; input labels remain visible. Focus rings, reduced motion, offline/empty/error states, and explicit data ages are required.

The design has no fabricated map. Its route line is a waypoint diagram. Distance screening remains explicitly separate from driving distance and the M6 readiness estimate requires confirmed route distance.

Charging is two short steps, not a form requiring arrival and departure at once. The persistent charging banner restores the unfinished visit. On finish, update battery and position and switch to the recomputed battery itinerary. Manual reference locations and stored locations must not be called current GPS.
