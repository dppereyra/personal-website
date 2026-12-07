# AGENTS.md

This file provides guidance to coding agents and contributors working in this repository.

## Project Overview

Personal website and blog for www.dppereyra.com built with Astro, Svelte, Tailwind CSS, and DaisyUI.

## Tech Stack

- **Framework**: Astro v5.17+ (static site generator)
- **UI Components**: Svelte v5.49+
- **Styling**: Tailwind CSS v4.1+ with DaisyUI plugin
- **Content**: Astro Content Collections for blog posts (Markdown)
- **Deployment**: Netlify
- **Node.js**: v24

## Development Commands

```bash
npm run dev              # Start development server (http://localhost:4321)
npm run full-build       # Run tests, generate resume PDF and slide deck PDFs, then build for production
npm run build:site       # Type check and build the site only
npm run preview          # Preview production build locally
npm test                 # Run tests once
npm run test:watch       # Run tests in watch mode
npm run test:ui          # Run tests with Vitest UI
npm run test:coverage    # Run tests with coverage report
npm run test:robot:chrome # Run Robot internal-link checks in Chrome
npm run test:robot:firefox # Run Robot internal-link checks in Firefox
npm run generate:resume  # Generate resume PDF from resume.json
npm run generate:slides  # Generate a downloadable PDF for each slide deck
```

### mise

[mise](https://mise.jdx.dev) (`mise.toml`) manages the local toolchain and wraps the common commands as tasks. `mise install` provides Node, Python and the Trivy CLI at the versions CI uses, and mise activates the `.venv-robot` virtualenv so `robot` is on `PATH`. Run `mise tasks` for the list; `mise run ci` runs the full build, the Robot helper unit tests and the Trivy gate.

- The npm scripts stay the canonical commands: CI and Netlify call them, and mise tasks wrap them (`run = "npm run …"`) instead of redefining them. Add a script to `package.json` first, then a task that calls it; never remove an npm script because a mise task covers it
- Tasks with no npm equivalent live only in `mise.toml`: `robot:unit`, `robot:e2e` (build, serve and run Robot in Chrome then Firefox; `ROBOT_BROWSERS=chrome` narrows it), `trivy` and `ci`
- When bumping Node, Python or Trivy, change `mise.toml` together with `ci.yml` and `netlify.toml`; `src/tooling-versions.test.ts` fails when they disagree, and also when a task calls an npm script that doesn't exist
- `.node-version` is not committed (a global gitignore on the maintainer's machine matches `.*-version`), so `mise.toml` is the only committed exact Node pin. Don't add checks or tooling that read `.node-version`
- **mise is local-only, by decision (2026-12-08).** Don't wire it into CI or Netlify: keep `setup-node`, `setup-python` and `trivy-action` in `ci.yml` (no `jdx/mise-action`) and `NODE_VERSION` in `netlify.toml`. Netlify picks Node only from `.nvmrc`, `.node-version` or `NODE_VERSION`, and doesn't read `mise.toml`, so making `mise.toml` the single source of truth would still leave Netlify out. Revisit only once Netlify supports it; until then these Netlify community threads were still open: the [mise.toml feature request](https://answers.netlify.com/t/feature-request-mise-en-place-aka-mise-added-to-available-software-at-build-time/159041) and [mise panicking on a project's own mise config](https://answers.netlify.com/t/mise-panic-in-initializing-phase-when-project-has-its-own-mise-config/155472)

## Agent Guidelines

- Prefer minimal, targeted changes that fit the existing Astro, Svelte, Tailwind, and DaisyUI patterns.
- Verify changes with the smallest relevant command, usually `npm test` or `npm run build:site`.
- Avoid changing generated artifacts unless the task specifically requires it.
- Keep this file as the single source of truth for repository-specific agent guidance.

## Target Platform

**Assume x86-64 (linux/amd64) for this project.** CI runs on GitHub-hosted
Linux runners and Netlify builds on Linux, both x86-64 with glibc — that is
the platform the site is actually built and deployed on, so it is the one
that decides correctness.

Local workstations may be arm64 macOS. Where the two disagree, x86-64 Linux
wins; verify there before concluding something is broken or fixed.

Two places this matters in practice:

- **The lockfile's native optional dependencies.** Entries such as
  `@astrojs/compiler-binding-*` are selected by `cpu`, `os`, and `libc`.
  Note `libc` (`glibc` vs `musl`) is independent of CPU architecture: both
  `linux-x64-gnu` and `linux-x64-musl` are x86-64.

  **Regenerate the lockfile inside `Dockerfile.test`, not on a macOS host.**
  Observed: regenerating on arm64 macOS with npm 11.16.0 strips the `libc`
  field from all 38 entries that carry it, while regenerating inside the
  x86-64 image with npm 11.19.0 preserves all 38. The committed lockfile
  matches the x86-64 result, which is the one that governs CI and Netlify.
  A diff that drops `libc` fields is therefore a host artifact to discard,
  not a legitimate change to commit.
- **The puppeteer/Chrome PDF pipeline** (`generate:resume`, `generate:slides`)
  produces platform-dependent output. PDFs built on macOS differ in size from
  the Linux-built ones Netlify serves, through font subsetting alone — so
  compare like with like, or compare on x86-64.

Use `Dockerfile.test` to get that platform locally (see below).

## Testing on the target platform

`Dockerfile.test` is a **test-only** image reproducing the deployment platform
(x86-64 Linux, glibc, Node 24). It is not part of the build or deploy path:
Netlify builds from `netlify.toml` and CI builds on its own runners, so
nothing in delivery reads it.

```bash
docker build --platform linux/amd64 -f Dockerfile.test -t personal-website-test .
docker run --rm personal-website-test              # unit tests, both PDF paths, build
docker run --rm personal-website-test npm test     # or a single command
```

It installs with a plain `npm ci` and no flags, matching CI — so a lockfile
that only resolves with `--legacy-peer-deps` fails the image build rather than
passing quietly and breaking someone's clean clone later.

Reach for it when a change touches dependency resolution, native optional
dependencies, or PDF generation. Ordinary source edits are still fine to
verify with `npm test` and `npm run build:site` on the host.

## Development Environment

Locally, `mise install` sets up the toolchain (see [mise](#mise)). Alternatively, use VS Code Dev Containers with:
- Node.js v24
- Ubuntu 24.04 base image
- Netlify CLI for deployment
- Docker-outside-of-docker support

To start developing:
1. Open the project in VS Code
2. Use "Reopen in Container" command
3. Run `npm run dev` to start the development server

## Project Structure

```
src/
├── content.config.ts   # Content collections schema (blog posts, slide decks)
├── content/
│   ├── blog/            # Blog post markdown files
│   └── slides/          # Marp slide deck markdown files
├── layouts/
│   └── Layout.astro    # Main layout with navigation and footer
├── pages/
│   ├── index.astro     # Home (latest posts + latest decks)
│   ├── rss.xml.js       # Combined RSS feed (posts + decks)
│   ├── about.astro     # About page (pulls from resume.json)
│   ├── contact.astro   # Contact page
│   ├── work.astro      # Work history (from resume.json)
│   ├── slides.astro    # Slide deck listing
│   ├── blog/
│   │   ├── index.astro       # Blog listing
│   │   ├── rss.xml.js         # Blog-only RSS feed
│   │   └── [...slug].astro   # Dynamic blog post pages
│   └── slides/
│       ├── rss.xml.js         # Decks-only RSS feed
│       └── [...slug].astro   # Dynamic slide deck pages
├── styles/
│   ├── global.css      # Tailwind CSS imports and DaisyUI plugin
│   └── marp-themes/    # Vendored Marp theme CSS (e.g. wave.css)
├── types/
│   └── resume.ts       # JSON Resume schema TypeScript types
├── utils/
│   └── marp.ts          # Marp deck rendering helper (marp-core)
└── resume.json         # JSON Resume data (update with your info)
```

## Architecture

**Routing**: File-based routing in `src/pages/`
- `index.astro` → `/` (Home: latest posts + latest decks)
- `rss.xml.js` → `/rss.xml` (combined RSS feed)
- `blog/index.astro` → `/blog` (blog listing)
- `blog/rss.xml.js` → `/blog/rss.xml` (blog-only RSS feed)
- `about.astro` → `/about` (displays info from resume.json)
- `work.astro` → `/work` (work history from resume.json)
- `slides.astro` → `/slides` (slide deck listing)
- `slides/rss.xml.js` → `/slides/rss.xml` (decks-only RSS feed)
- `contact.astro` → `/contact`
- `blog/[...slug].astro` → `/blog/{slug}` (dynamic routes)
- `slides/[...slug].astro` → `/slides/{slug}` (dynamic routes)

**Navigation**: nav tabs are, in order, Home (`/`), Blog (`/blog`), Decks (`/slides`), Work (`/work`), About (`/about`), Contact (`/contact`) — defined in `src/layouts/Layout.astro`. Keep this order when adding/removing tabs.

**Home page**: `src/pages/index.astro` shows the `RECENT_POSTS_LIMIT` (3) most recent blog posts and `RECENT_DECKS_LIMIT` (2) most recent decks side by side, each section linking through to its full listing (`/blog`, `/slides`)

**Search & tag filtering**: `/blog` and `/slides` both use `src/components/SearchableList.svelte` (a `client:load` Svelte island) instead of a static list — a text box filters on title/description (case-insensitive substring), and clicking one or more tag chips filters to items matching any selected tag (OR), combined with the text filter (AND). Items are computed at build time from the collection and passed in as a plain serializable prop (dates as ISO strings, not `Date` objects, to survive the Astro→Svelte hydration boundary). Tests in `src/components/SearchableList.test.ts` follow the existing `Button.test.ts` pattern (`@testing-library/svelte`); interacting with the component in a test needs `await tick()` (from `'svelte'`) after dispatching an event for Svelte 5's reactivity to flush before assertions.

**Blog System**: Uses Astro Content Collections
- Blog posts are markdown files in `src/content/blog/`
- Schema defined in `src/content.config.ts`
- Frontmatter fields: `title`, `description`, `pubDate`, `updatedDate`, `tags`
- Posts are sorted by `pubDate` (newest first) on `/blog`

**Slide Deck System**: Separate Astro Content Collection, rendered with Marp (nav tab labeled "Decks")
- Slide decks are markdown files in `src/content/slides/`, kept in their own folder rather than mixed into `blog/`
- Schema (same shape as blog posts) defined in `src/content.config.ts`
- Frontmatter carries **both** the site's display metadata (`title`, `description`, `pubDate`, `updatedDate`, `tags`) and Marp's own directives (`marp: true`, `theme: wave`, `paginate: true`, etc.) in the same YAML block — Astro's schema ignores keys it doesn't recognize, and Marp ignores keys it doesn't recognize, so no splitting is needed
- Rendering: `src/utils/marp.ts` uses `@marp-team/marp-core` to render a deck's raw markdown (read directly from disk via Node `fs`, not via the content collection's `.body`, since Astro strips frontmatter before exposing `.body` and Marp's own front-matter parser needs to see it) into HTML/CSS at build time. The HTML/CSS is injected inline into the page via Astro's `set:html` — no iframe, no separate static-HTML build step
- Theme: [Wave](https://github.com/JuliusWiedemann/MarpThemeWave) (MIT), vendored at `src/styles/marp-themes/wave.css`
- Decks are sorted by `pubDate` (newest first) on `/slides`
- **Download PDF**: `scripts/generate-slide-pdfs.js` renders each deck (reusing `renderSlides()`) into a standalone HTML document and prints it to PDF with Puppeteer (already a dependency for the resume PDF), one page per slide via `break-after: page`. Output goes to `public/slides/<slug>.pdf` (gitignored, like `public/resume.pdf`), wired into `npm run full-build` as `generate:slides`. The deck page links to it as a "Download PDF" button
- **View Deck (presentation mode)**: a client-side `<script>` on the deck detail page clones the already-rendered `<svg data-marpit-svg>` slides one at a time into a fullscreen overlay (`position: fixed; inset: 0`), re-wrapped in a fresh `div.marpit` so the theme's `div.marpit > svg > foreignObject > section`-scoped CSS still applies to the clone. Also requests the Fullscreen API on a best-effort basis. Click / ArrowRight / Space advances, ArrowLeft goes back, Escape (or exiting fullscreen any other way) closes it

**Syndication (RSS)**: three RSS 2.0 feeds, built with the official `@astrojs/rss` package (needs `astro.config.mjs`'s `site` option, already set)
- `/rss.xml` — combined feed: latest posts and decks merged and sorted by `pubDate`, each item tagged with a `post`/`deck` category
- `/blog/rss.xml` — blog posts only
- `/slides/rss.xml` — decks only
- All three are advertised via `<link rel="alternate" type="application/rss+xml">` in `Layout.astro`'s `<head>` (so browsers/readers auto-discover them on every page), plus a visible "RSS" button on the Home, Blog, and Decks listing pages linking to the matching feed
- Atom was considered and intentionally skipped — RSS 2.0 alone covers virtually every feed reader; add an Atom variant only if a specific consumer actually requires it

**Styling**: Tailwind CSS v4 with DaisyUI
- Global styles in `src/styles/global.css`
- DaisyUI plugin configured via `@plugin "daisyui"`
- Components use DaisyUI classes (navbar, card, footer, form controls, etc.)

**Layout**: Single base layout (`Layout.astro`)
- Imports global CSS
- Provides navigation, main content slot, and footer
- All pages extend this layout

## Adding Blog Posts

Create a new markdown file in `src/content/blog/`:

```markdown
---
title: 'Post Title'
description: 'Brief description'
pubDate: 2026-02-03
tags: ['tag1', 'tag2']
---

Your markdown content here...
```

The post will automatically appear on the homepage and be accessible at `/blog/{filename}`.

## Adding Slide Decks

Create a new markdown file in `src/content/slides/`:

```markdown
---
marp: true
theme: wave
paginate: true
title: 'Deck Title'
description: 'Brief description'
pubDate: 2026-02-03
tags: ['tag1', 'tag2']
---

# First Slide

Content...

---

## Second Slide

Content...
```

Slides are separated by `---` on its own line. The deck will automatically appear on `/slides` and be accessible at `/slides/{filename}`.

## JSON Resume Integration

The site uses [JSON Resume](https://jsonresume.org/) schema for structured resume data.

**Resume File**: `src/resume.json`

**TypeScript Types**: `src/types/resume.ts` contains full JSON Resume schema types

**Pages Using Resume Data**:
- `/about` - Displays basics, skills, interests, and social profiles
- `/work` - Shows work history with positions, companies, dates, and highlights

**Updating Your Resume**:
1. Edit `src/resume.json` with your information
2. Follow the [JSON Resume schema](https://jsonresume.org/schema/)
3. Pages automatically update based on the data

**Key Resume Sections**:
- `basics` - Name, label, summary, email, profiles, location
- `work` - Employment history with highlights
- `projects` - Personal and professional projects
- `skills` - Technical skills grouped by category
- `education` - Academic background
- `certificates` - Professional certifications
- `interests` - Personal interests and hobbies

The resume data is type-safe with TypeScript interfaces matching the official JSON Resume schema.

### PDF Resume Generation

**Automatic Generation**: Resume PDF is generated automatically during `npm run full-build`

**Manual Generation**:
```bash
npm run generate:resume
```

**How it Works**:
1. `scripts/generate-resume-pdf.js` reads `src/resume.json`
2. Uses `resumed` CLI with `jsonresume-theme-even` theme
3. Generates PDF using Puppeteer (headless Chrome)
4. Outputs to `public/resume.pdf` (accessible at `/resume.pdf`)
5. Runs during `npm run full-build` before the Astro build

**Download Button**: The About page includes a download button for the PDF resume

**Theme**: Uses `jsonresume-theme-even` (professional, clean design)
- Can be changed by modifying `--theme` parameter in the script
- Other themes: `jsonresume-theme-stackoverflow`, `jsonresume-theme-elegant`, etc.
- Must install theme package: `npm install -D jsonresume-theme-<name>`

**Dependencies**:
- `resumed` - Modern JSON Resume CLI
- `puppeteer` - Headless Chrome for PDF generation
- `jsonresume-theme-even` - Resume theme

**Generated File**: `public/resume.pdf` (90KB, excluded from git)

## Testing

**Frameworks**: Vitest v4 with @testing-library/svelte, plus Robot Framework for browser E2E checks

**Configuration**: `vitest.config.ts`
- Environment: jsdom (for DOM testing)
- Globals enabled
- Browser conditions for Svelte 5 compatibility

**Running Tests**:
- Test files: `src/**/*.{test,spec}.{js,ts,svelte}`
- Utility tests: Direct unit tests (see `src/utils/formatDate.test.ts`)
- Component tests: Use wrapper components for Svelte 5 compatibility (see `src/components/Button.test.ts` and `ButtonTestWrapper.svelte`)
- Robot E2E: `npm run build:site`, `npm run preview:e2e`, then `npm run test:robot:chrome` or `npm run test:robot:firefox`

**Writing Tests**:
- For utilities: Standard Vitest tests
- For Svelte components: Create a test wrapper component (e.g., `ComponentTestWrapper.svelte`) to work around Svelte 5 snippet/render limitations in testing-library
- Coverage reports: Generated in `coverage/` directory
- For browser E2E: Robot Framework crawls internal links from the built site and verifies they do not resolve to 404 pages in both Chrome and Firefox

## CI/CD

**GitHub Actions** (`.github/workflows/ci.yml`):
- Runs on all pushes to `production`/`staging`/`master` and on all pull requests
- **Jobs:**
 - `lint-and-typecheck`: Runs `astro check` for type checking
  - `test`: Runs Vitest tests
  - `e2e-robot`: Runs Robot Framework internal-link checks in Chrome and Firefox against the built site
   - `build`: Runs the full production build to verify tests, PDF generation, and site build all succeed
  - `trivy`: Scans the repository with Trivy (vulnerabilities, misconfigurations, secrets) and fails on HIGH/CRITICAL findings that have a fix available

**Pull Request Requirements:**
All PRs must pass:
1. Type checking (Astro check)
2. All tests passing
3. Build succeeds
4. Trivy scan passes

**Quality and security tooling** — each tool has one job:

| Tool | Owns | Where |
|---|---|---|
| Dependabot | Dependency and GitHub Actions **versions** | `.github/dependabot.yml` |
| SonarCloud | Everything else: code quality, bugs, code-level vulnerabilities, security hotspots | [sonarcloud.io project `dppereyra_personal-website`](https://sonarcloud.io/project/overview?id=dppereyra_personal-website) |
| Trivy | CI gate for known-vulnerable dependencies, IaC/Dockerfile misconfigurations, and committed secrets | `trivy` job in `.github/workflows/ci.yml` |

**Dependabot** (`.github/dependabot.yml`):
- Monitors npm dependencies and GitHub Actions weekly, batched into one grouped PR per ecosystem
- Responsible only for keeping versions current; do not hand-bump versions it manages

**SonarCloud**:
- Connected through the SonarCloud web UI using automatic analysis, so there is no `sonar-project.properties` or CI job
- Automatic analysis does not import test coverage. Adding coverage requires switching to CI-based analysis and turning automatic analysis off first — SonarCloud rejects a CI scan while automatic analysis is enabled

**Trivy**:
- Runs `aquasecurity/trivy-action` pinned to a commit SHA, with the Trivy CLI version set explicitly
- Reproduce locally with `trivy fs --scanners vuln,misconfig,secret --severity HIGH,CRITICAL --ignore-unfixed --skip-dirs node_modules --skip-dirs .venv-robot .`
- Fix findings rather than suppressing them

**Coverage Reports**:
- Generated locally by Vitest (`npm run test:coverage`) in multiple formats (text, JSON, HTML, LCOV)
- Not uploaded as a CI artifact; run locally when you need to inspect coverage
- Excludes test files and content collections from coverage

## Code Conventions

- 2-space indentation (enforced by `.editorconfig`)
- UTF-8 encoding
- Trim trailing whitespace
- Insert final newline

## Deployment

Configured for Netlify deployment via netlify-cli. The site is configured for www.dppereyra.com domain.

Staging and production are served by one Netlify project, `dppereyra-website` (renamed from `www-dppereyra-production` on 2026-10-29).

**Branch Roles**:
- `dev` - the integration branch and **staging**: each merge deploys the Netlify branch deploy at `https://dev--dppereyra-website.netlify.app`. Protected: changes arrive only through pull requests from short-lived branches, so staging rebuilds once per merged change rather than on every commit
- `master` - **production**, deployed to www.dppereyra.com. Protected: changes arrive only through a pull request from `dev`

**Release flow**: work happens on a short-lived branch, reaches `dev` through a pull request (whose deploy preview is checked first), is verified on staging, and is released by a pull request from `dev` → `master`. Merging that PR is the promotion: Netlify deploys `master` to production, the `newrelic-deploy-marker` build plugin records the deploy in New Relic, and `release.yml` creates the dated GitHub Release.

**Environments**, as the site sees them (`src/utils/site-context.ts`, `src/utils/newrelic-config.ts`):

| Surface | Netlify context | robots.txt / noindex / sitemap | New Relic `environment` |
|---|---|---|---|
| `master` on www.dppereyra.com | production | Allow / none / published | `production` |
| `dev` branch deploy (staging) | branch-deploy | Disallow / noindex / none | `staging` |
| Pull request deploy previews | deploy-preview | Disallow / noindex / none | `preview` |
| Local and CI builds | none | Disallow / noindex / none | no agent |

**Uptime**: New Relic Synthetics runs a ping monitor every 5 minutes, from US East, US West and EU West, against production (`www.dppereyra.com (production)`) and staging (`dev branch deploy (staging)`), tagged `environment` and `app: personal-website`. Ping checks don't count against the free tier's synthetics quota. When the staging URL changes, update that monitor's URI.

**Full development loop** (the whole sequence, not just the branch flow):
1. Write tests first, before the implementation they cover
2. Get security input before writing code that touches auth, dependencies, secrets, or anything externally exposed (new endpoints, headers, forms) — not just a post-hoc review after the fact
3. Write the implementation
4. Push to a short-lived branch and open a pull request into `dev`; once CI and its deploy preview pass, merge it
5. Once the `dev` branch deploy is live, verify staging — both a QA pass (exercise the actual feature in a real browser, not just unit tests) and a security pass (for anything touching the areas in step 2): `BASE_URL=<staging URL> NEW_RELIC_ENVIRONMENT=staging npm run test:robot:site`
6. Open the release PR from `dev` → `master`
7. Wait for its Netlify deploy preview and verify it with QA/security the same way (`NEW_RELIC_ENVIRONMENT=preview`)
8. Merge to `master`
9. Verify production itself — deploy-preview behaviour isn't guaranteed identical to a real deploy (response headers through Cloudflare, env-var-dependent branching): `BASE_URL=https://www.dppereyra.com NEW_RELIC_ENVIRONMENT=production npm run test:robot:site`, the New Relic deploy marker for the commit, and the GitHub Release

Steps 5, 7 and 9 are real verification gates, not formalities — confirm the actual behavior (build a fresh local build, curl the live headers/feeds, drive a real browser) rather than trusting a report at face value. Production only ever changes through steps 6–8, and only once staging is actually confirmed good, not just "PR opened."

**Running the Robot suites against a deployed site**: `npm run test:robot:site` (tests/robot/run_deployed.py) runs every suite against `BASE_URL`. Netlify sometimes answers automated browsers on `*.netlify.app` with a "We are verifying your connection" bot challenge; every suite's `Test Teardown` (`Note Netlify Challenge If The Test Failed`) tags a failure caused by it `netlify-challenge`, and the runner reruns only those tests after a pause (`NETLIFY_CHALLENGE_WAIT`, default 60s; `NETLIFY_CHALLENGE_RETRIES`, default 2) and merges the results. Real failures, and tests still challenged after the retries, fail the run. In Chrome the suites also block Netlify's deploy-preview review toolbar, which otherwise sits over the page and intercepts clicks.

**Checking deploy readiness by polling headers**: the `*.netlify.app` URLs (deploy previews, the `dev` branch deploy) are served directly by Netlify and return an `etag` header. `www.dppereyra.com` is fronted by Cloudflare in front of Netlify and does not return `etag` — a `curl` loop polling for that header on the apex domain will hang forever. Poll `cache-status`/`age` or the Netlify API's deploy `state` instead when checking the live production domain specifically.
