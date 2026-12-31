# Stagerow brand

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./logo-on-dark.svg" />
  <img src="./logo-on-light.svg" width="380" alt="Stagerow" />
</picture>

Three rows joined into an S: plan hands to staff, staff hands to run.

## Logo

| File                                     | Use it for                                   |
| ---------------------------------------- | -------------------------------------------- |
| [`logo-on-dark.svg`](logo-on-dark.svg)   | Logo and name on a dark background           |
| [`logo-on-light.svg`](logo-on-light.svg) | Logo and name on a light background          |
| [`mark.svg`](mark.svg)                   | The symbol alone                             |
| [`mark-white.svg`](mark-white.svg)       | One color, on photos or solid brand colors   |
| [`mark-dark.svg`](mark-dark.svg)         | One color, on light backgrounds and in print |
| [`../prod/logo.svg`](../prod/logo.svg)   | The app icon, for avatars and store listings |

- Leave clear space around the logo at least as tall as one of its rows.
- Do not recolor the rows, stretch, rotate or outline the logo.
- The logo is written "stagerow". In sentences the product is "Stagerow".
- The three steps are always **Plan, Staff, Run**, as they appear in the app.

The full-color app icon is for releases only. Nightly is white on violet and development is white on teal, so the three are easy to tell apart.

## Color

| Name   | Hex       | Role                                                  |
| ------ | --------- | ----------------------------------------------------- |
| Base   | `#0A0E17` | Dark background                                       |
| Violet | `#7C3AED` | Brand accent, orchestration, main buttons and focus   |
| Cyan   | `#06B6D4` | Work in progress: running tasks and live information  |
| Slate  | `#64748B` | Lines and structure                                   |
| White  | `#F8FAFC` | Text on dark                                          |
| Indigo | `#4F46E5` | Only inside the logo, where violet hands over to cyan |

Violet and slate are too dark to read as small text on the base color. Use `#A78BFA` for violet words and `#94A3B8` for quiet text there. White text belongs on violet, never on cyan.

These are the app's default dark theme. The default light theme keeps its white surfaces and takes the same accents. Themes picked in Settings replace them.

## Type

- **Inter** for everything people read. Bold for headings and the logo.
- **JetBrains Mono** for code, commands and file paths only.

Both ship with the app.
