# CodePath: Online IT Courses Catalog

Theme #5 of the Web Technologies course. Lab 3 adds the visual layer (SCSS, 7-1, BEM, mobile first)
to the semantic markup from lab 2. The design comes from the Figma file of lab 1.

| Page | File | Purpose |
| --- | --- | --- |
| Home | `src/index.html` | hero, categories, featured courses, benefits |
| Courses | `src/list.html` | filters, sorting, course cards, pagination |
| Course details | `src/details.html` | intro band, enroll card, syllabus, instructor, reviews |
| Enrollment | `src/form.html` | order summary and enrollment form |

## Commands

```bash
npm install
npm run dev            # Vite dev server
npm run build          # static site into docs/ (GitHub Pages serves this folder)
npm run lint           # ESLint
npm run lint:css       # stylelint (standard-scss + stylelint-order, BEM pattern)
npm run lint:html      # HTMLHint over docs/*.html
npm run validate:html  # W3C Nu validator for docs/*.html and the compiled CSS (needs Java)
```

## Styles: architecture 7-1

```
src/scss/
├── abstracts/   variables (tokens from Figma), functions, mixins, placeholders. No CSS output
├── vendors/     self-hosted Inter variable font
├── base/        reset, typography, animations, utilities, print
├── themes/      default (light) theme as CSS custom properties
├── layout/      header, nav, footer, grid and page sections
├── components/  button, input, card, category, pagination, breadcrumb, review
├── pages/       home, list, details, form
└── main.scss    only @use, no rules
```

* Modules: `@use` and `@forward` only, no `@import`.
* Functions: `rem()`, `space()`, `tint()`, `shade()`, `weight()`, `duration()`.
* Mixins: `media-up`, `container`, `flex`, `grid`, `text-style`, `type`, `focus-ring`, `transition`,
  `button-variant`, `form-control`, plus the bonus own grid `row` and `col`.
* Components and layout contain no literal HEX codes and no `px` values: everything comes from tokens.
* Naming is BEM (`block__element--modifier`), selectors stay flat (one class plus a pseudo-class at most).

## Responsive

Mobile first, `min-width` queries only. Breakpoints come from the Figma grids:

| Name | Width | Grid |
| --- | --- | --- |
| sm | 360 | 4 columns, 16 px margins |
| md | 768 | 8 columns, 24 px margins |
| lg | 1280 | 12 columns, container 1200 |

Images keep the `picture` and `srcset` markup from lab 2. CSS fixes the proportions with `aspect-ratio`.

## Accessibility

* Visible `:focus-visible` outline on every interactive element, skip link, `aria-current` in the menu.
* `prefers-reduced-motion` is respected, only `opacity` and `transform` are animated.
* The burger menu works without a mouse (Escape closes it); without JavaScript the menu stays open.
* Text and background pairs keep a contrast of at least 5.8:1.

## Notes

* UI language is English.
* `docs/` is the build output; rebuild it with `npm run build` after every change.
