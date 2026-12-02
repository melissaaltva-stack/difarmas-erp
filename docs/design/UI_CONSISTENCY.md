# FARMI — Visual consistency review

Scope: existing ERP, original branch, screens only. No database or business changes.
A legacy stylesheet contains more than 1,300 important overrides and duplicate component rules. The shared screen-only stylesheet establishes a reviewable common layer while preserving module-specific field widths and printing.

| Primitive | Contract |
|---|---|
| Typography | 14px body/controls; 12px metadata and table headers; 16px sections; 18px headings; 22px key amounts |
| Spacing | 4/8/12/16/20px; consistent page gutters, form gaps, action gaps |
| Cards | 12px corners, restrained border/shadow |
| Controls | 36px standard minimum; icon button 34px and centered 16px icon; mobile 40–44px actions |
| Windows | 14px corners, viewport-bounded; preserve specialized widths (including invoice and collection windows) |
| Color | configured FARMI accent, semantic warning/destructive states, dedicated dark surface/field tokens |
| Search | one visible outline; transparent inner input |

Playwright tests collect computed measurements and screenshots for 17 routes, light/dark desktop and light mobile, plus product modal. Synthetic data only. Initial audit is pending CI and rendered review; do not claim physical printers or every individual modal verified. Keep previously requested invoice field dimensions and responsive behavior; prioritize findings from captured screens before adding more exceptions.
