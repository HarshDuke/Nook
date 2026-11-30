# Computed synthetic working cases

All readings are synthetic. The 10 MW connection and 6 MW peak are imposed assumptions, not verified capacities. Weather is generated from climate normals. The raw area/equipment illustrations are uncalibrated.

| Site | Raw peak MW | Multiplier to 6 MW | Raw MWh/year | Normalized MWh/year | Mean normalized MW |
|---|---:|---:|---:|---:|---:|
| SGR | 0.447 | 13.41 | 587 | 7865 | 0.898 |
| BNA | 0.592 | 10.13 | 979 | 9916 | 1.132 |

The large normalization multipliers change implied equipment scale; these are conditional load shapes, not predictions of actual campus demand.

| Site | Scenario | IT MW at 99% fully served UTC days | Strict IT MW, same battery | Battery MW / nameplate MWh | Failed days / shortfall hours |
|---|---|---:|---:|---:|---:|
| SGR | No battery | 3.770 | 3.040 | 0.000 / 0.000 | 3 / 1.25 |
| SGR | Low battery | 4.098 | 3.368 | 0.410 / 1.639 | 3 / 1.25 |
| SGR | Moderate battery | 4.713 | 3.983 | 1.178 / 4.713 | 3 / 1.25 |
| SGR | High battery | 6.052 | 5.461 | 3.026 / 12.104 | 3 / 4.75 |
| BNA | No battery | 3.683 | 3.040 | 0.000 / 0.000 | 3 / 1.25 |
| BNA | Low battery | 4.003 | 3.360 | 0.400 / 1.601 | 3 / 1.25 |
| BNA | Moderate battery | 4.603 | 3.961 | 1.151 / 4.603 | 3 / 1.25 |
| BNA | High battery | 5.626 | 5.290 | 2.813 / 11.252 | 3 / 1.75 |

99% of fully served UTC days permits three failed days. It is not guaranteed uptime. No-battery 100% service is 3.04 MW IT at both sites. All storage is four-hour nameplate, 10/25/50% of resulting IT power; usable energy is reduced for SOC/degradation and efficiency. PUE=1.25, residual-headroom reserve=5%.

Exact settings, components and method are in research-and-method.md and results.json. Use 15-minute data for sizing; hourly files are energy-conserving averages.
