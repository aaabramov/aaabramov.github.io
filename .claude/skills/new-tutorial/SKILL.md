---
name: new-tutorial
description: Write, change, or review an interactive tutorial in the aaabramov.github.io knowledge base. Use whenever the task is to add a tutorial page under tutorials/<slug>/, to edit an existing one, to register it on the homepage, or to check one before publishing — for example "write a tutorial about X", "add a section to the embeddings tutorial", "why does this tutorial look wrong on a phone". Covers the one-file rule, the theme tokens, the palette constraints, and the preflight script.
---

# Writing a tutorial

Tutorials are **self-contained static HTML** at `tutorials/<slug>/index.html`.
One file. No build step, no bundler, no shared stylesheet.

## Start from the template, do not copy a tutorial

```sh
mkdir -p tutorials/<slug>
cp tutorials/_template/index.html tutorials/<slug>/index.html
```

`tutorials/_template/index.html` already holds the theme tokens for both
themes, the back-link bar with the theme toggle, the link rule, the
narrow-screen safety rules, the reduced-motion block, and the component
styles. Copying a finished tutorial instead pulls in that page's own widgets
and wastes a large read.

Jekyll ignores a directory whose name starts with `_`, so the template never
publishes.

## Register it on the homepage

Add an entry at the top of `_data/tutorials.yml`:

```yaml
- slug: <slug>
  title: "Four words or so"
  subtitle: "One sentence stating the payoff, not the topic."
  tags: [two, or, three]
  published: 2026-12-22
```

Keep `published` unique. The homepage sorts on that field alone, so a tie
leaves card order undefined. The preflight script checks this.

## Run the preflight before you call it done

```sh
node scripts/check-tutorial.mjs <slug>    # one tutorial
node scripts/check-tutorial.mjs           # all of them
```

It parses the data file the way Jekyll will, checks structure and the leak
rules, then drives a real browser: both themes, console errors, text contrast
on the rendered page, horizontal overflow at 390px, and the toggle round trip.
Exit code 1 means at least one FAIL.

To look at a page yourself:

```sh
python3 -m http.server 8753
# http://localhost:8753/tutorials/<slug>/
```

`bundle exec jekyll serve` is broken on this machine, so the Liquid homepage
cannot be previewed locally. The preflight covers the data file instead.

## The theme contract

Dark is the base. A script in `<head>` sets `data-theme` before the first
paint: the stored choice, else the OS preference, else dark. The toggle writes
`kb-theme` to `localStorage`.

- **Never hard-code a colour outside the token blocks.** A raw `rgba()` in a
  rule does not flip with the theme. Add a token, including for translucent
  washes, and define it in both blocks.
- **Reading a colour in JS?** Read the token, so it follows the theme:
  `getComputedStyle(document.documentElement).getPropertyValue("--fg")`.
  Re-read it on each draw. Do not cache it.
- **A rendered scene can stay dark in both themes.** `game-of-life-3d` pins its
  WebGL viewport by redefining the text tokens on the container, because custom
  properties inherit. Do the same for a surface that is a picture, not a page.
- **Watch specificity.** A page-level rule such as `.guide a` outranks a bare
  `a`. Fix the colour where the winning rule is.

## Palette rules

`--accent` (`#7aa2f7`) and `--accent-2` (`#bb9af7`) are **indistinguishable as
a categorical pair**: ΔE 0.3 under protanopia. Never use them for two series in
a chart, two columns in a comparison, or alternating bands. As decoration in a
gradient or a hover state they are fine.

- Verified categorical pair: `--accent` + `--warn`. Dark ΔE 22.6 protan,
  light ΔE 29.1 protan.
- **No safe third hue exists.** For a third category, band on lightness within
  one hue, or use a non-colour encoding such as a marker shape.
  `semantic-search-from-scratch` does this: its third series is a neutral plus
  its own marker.
- Status colours `--good`, `--warn`, `--bad` are reserved for state. Never
  reuse one as "series 4".

Validate rather than eyeball. The `dataviz` skill ships the checker:

```sh
node scripts/validate_palette.js "#hex,#hex" --mode dark --surface "#141925" --pairs all
```

## Writing

- Interactive pieces must **compute something real**. A demo the reader can
  break teaches more than a fixed animation. Prefer a live computation, such as
  WebCrypto signing a token, over a scripted replay.
- **Libraries are fine.** This is a read-only blog, so the usual XSS argument
  does not apply. Pin exact versions from a CDN. Guard every CDN dependency so
  the page still works when it is unreachable: `window.Prism && Prism.highlightAll()`,
  `try/catch` around a dynamic `import()`, and animation libraries only as
  flourish on top of state the render functions already produce.
- **Give any canvas an explicit CSS height.** Device-pixel-ratio rescaling grows
  an unsized canvas on every redraw, silently.
- Put a table whose cells cannot wrap inside a `.scroll-x` wrapper, or it
  widens the whole page at phone width.
- Check facts against the vendor's own documentation before writing them down.
  Claim formats, URNs, and defaults change.

## This repo is public

No real hostnames beyond `blog.iamandrii.com`, no personal details, no employer
names, no machine paths, no secrets. Use `example.com`, `acme`, and RFC 5737
addresses. The preflight greps for the common cases, but it is not a substitute
for reading what you wrote.

## Publishing

Branch, commit, push, open a PR with `gh`, merge to `master`. Pages redeploys
automatically. Stage only the files for the task. The working tree often carries
unrelated changes, so never `git add -A`.
