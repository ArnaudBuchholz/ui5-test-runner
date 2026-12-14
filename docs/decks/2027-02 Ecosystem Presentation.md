# Design: "Building with AI without losing control" — a 40-minute talk on ui5-test-runner

## Intent and why

A ~40-minute talk for a developer audience, telling the story of how AI was
used to *build* ui5-test-runner v6 and how the tool now *serves* AI. The goal
is not to showcase the project for its own sake: it is to send every developer
home with **one concrete, copyable idea and the conviction to apply it to their
own project**.

The idea is deliberately small and humble so it transfers: **write the spec once,
in markdown with frontmatter, and generate everything else from it.** An option
is not code you edit — it is a document. From that one document you get CLI code,
the in-browser agent's config, validators, human documentation, and a knowledge
entity an AI agent can read. Around that hero sits a guardrail subplot (ADRs and
contract tests) and a second act where the same documents become something an AI
consumes and grades.

The talk is an adaptation and expansion of the existing written article
`docs/decks/2026-11 Quality Newsletter.md` ("Building with AI without losing
control: the ui5-test-runner v6 rewrite"). That article is the proven prose
spine; this talk promotes the markdown-as-source idea to the hero beat and adds a
flywheel diagram as the closing synthesis.

### The one-sentence takeaway

Give AI a single source of truth and a way to check itself, and it becomes a
reliable collaborator instead of a liability.

## Audience and context

- **Who:** fellow developers; people curious how AI can improve their own
  projects. Mixed seniority assumed. Not UI5 specialists — UI5 is the setting,
  not the subject.
- **AI-tooling baseline: mixed/varied** — some daily agent users, some barely
  started. Consequence for the build: ground each AI concept (MCP's two tools,
  LLM-as-judge, contract-as-spec) in *one* plain sentence before going deep, so
  newcomers aren't lost and heavy users aren't patronised. Do not spend whole
  setup minutes on basics.
- **Speaker:** the maintainer (Arnaud Buchholz), told in the **first person**.
  The villain/betrayal arc depends on lived experience — "I lost hours", "the
  first pass I got looked clean and was wrong". (Builder-check call, confirmed.)
- **Venue:** public and recorded.
- **What they should do after:** (1) have a concrete worked example in hand;
  (2) leave with transferable patterns — single source of truth, ADRs as AI
  guardrails, contract tests AI can't rewrite, and testing docs for LLM
  consumers.

## Goals

- Deliver one memorable hero idea (markdown+frontmatter as a single source of
  truth that fans out to five artifacts) and make it copyable.
- Tell it as a *story* with a villain and stakes, not a catalogue of techniques.
- Cover the five requested exhibits, each earning its place in the narrative:
  1. Skills → options defined as markdown+frontmatter (HERO).
  2. Drivers implemented against one shared contract test.
  3. Traces validated/improved by asking an LLM to troubleshoot.
  4. ADR-driven development via the file→ADR index.
  5. The MCP server generated from the docs, tested with TOML LLM-as-judge
     scenarios.
- End on the "flywheel" synthesis image and the developer role-shift.

## Non-goals

- Not a ui5-test-runner feature tour or sales pitch.
- Not a UI5/OPA/QUnit tutorial.
- Not a general "state of AI" talk — it stays grounded in this one project.

## Anti-goals (what would make it a failure even if it "works")

- A rushed five-topic tour with no spine — the thing we explicitly diagnosed as
  the risk. If the audience remembers five tricks and no single idea, it failed.
- Reading as AI hype or AI doom. The article's honesty ("confidently wrong",
  token cost, judge noise floor) is a feature; keep it.
- The hero idea buried mid-talk as one technique among equals.

## Constraints

- **40 minutes of content + a separate 20-minute Q&A** (60-minute slot). The
  8/18/9/5 budget below is the full 40 and does not need to reserve time for
  Q&A. Trim Act 3 first only if a rehearsal overruns 40.
- **Public, recorded talk.** Two figures are internal and must be cleared or
  softened by the speaker before they go on a public slide: **~100 teams in CI**
  and the **sabik quality metrics** table. The npm download figure
  (≈20k/week) is publicly verifiable and safe.
- **Narrated for now; one live demo is aspirational.** The talk must stand up
  fully narrated with pre-captured snippets. A single optional live beat (add an
  option → `make options` → five files change) is the natural demo slot if the
  speaker decides to build one later — the structure reserves the spot but does
  not depend on it.
- **Source material already exists:** the newsletter article, the 14 ADRs and
  their index, `AGENT_BEHAVIOR.md`, the `add-option` skill, `browser.test.ts`,
  the v5/v6 architecture PNGs in `docs/decks/`, and the sabik quality metrics
  table.

## Approaches considered

- **A — Problem-first (the article's own arc):** villain → AI betrayal →
  guardrails → testing docs for LLMs → close. Proven, emotional, low-risk to
  build because the prose exists. Weakness: the markdown hero risks being buried
  mid-talk.
- **B — Hero-first:** open cold on one doc becoming five artifacts, then justify
  it backwards. Sharpest single idea, but front-loads mechanism before the
  audience feels the pain; risks reading as a product pitch.
- **C — Build-the-flywheel:** assemble one diagram live across the whole talk;
  v5 is the broken wheel. Strongest "aha" if the metaphor lands; most work to
  build and forced if it doesn't.

**Chosen: A as the backbone, finishing with C's flywheel as the synthesis.**
(Decided with the speaker.) This keeps the article's proven emotional arc,
promotes the markdown hero to its own beat so it is not buried, and delivers the
flywheel as the single image the audience photographs and takes home — while
being the lowest-risk to build since the narrative already exists in prose. B was
rejected: the villain (v5's silent failures) is what makes the hero *land*, so
the pain must come first.

## The narrative — act structure and time budget

The flywheel diagram (approach C) is present on screen from Act 2 onward and
gains one spoke per beat; it is only *completed and named* at the close. The hub
of the wheel is always the same: **one markdown+frontmatter document.**

### Act 1 — The tired tool (~8 min) · the villain

The tool is a real success (≈20k downloads/week, ~100 teams in CI) — and that is
the uncomfortable setup: v5 *worked*, it was just *tired*. Concrete pain, because
"legacy is hard" is too vague:

- **The silent lie (cold open).** Adding a `start` option collided with an
  internal `start` timestamp. Nothing crashed — it just reported wrong timings
  for hours of debugging. *Code that lies quietly.* This anecdote is planted
  here deliberately; the hero beat in Act 2 pays it off.
- **Tracing you had to earn.** "Fails on CI, not locally" meant: turn on traces,
  re-run, collect scattered per-process files, squint, repeat. Plants the Act 3
  trace payoff.
- **The browser model fought the browser.** A browser *process* per test page:
  ~2s startup each, cold cache, UI5 resources re-downloaded. Teams said Karma was
  faster — and were right.
- **Chrome moved the goalposts.** Recent Chrome blocked localhost from a remote
  URL; the common workaround (disable browser security) is neither safe nor
  scalable.

Close Act 1 on **the bet**: three options — keep patching (unsustainable), hand
off to a second maintainer (impossible; too brittle), or rebuild with guardrails.
Chosen: rebuild. A few months to save thousands of downstream hours *and* produce
something someone else could maintain. State the three v6 pillars briefly
(reliability / speed / maintainability) and the measured wins (≈30% faster;
OpenUI5 31k-test run 15→6 min) — the sabik metrics table is the evidence slide.

### Act 2 — Building with AI, and the betrayal (~18 min) · AI as disciplined builder + the HERO

Open honestly: AI entered *after* the architecture was set (file layout,
platform abstraction, logging). Constraints came before the assistant touched
production code.

- **Where AI was brilliant (go fast on safe):** scaffolding UI from a text
  wireframe, CTRF report format converters, first-draft tests. Saved real weeks.
- **The betrayal (go slow on risky):** the first pass at browser spawning /
  lifecycle looked "plausible, clean, confident, well-named" — and hid subtle
  race conditions that would have been a field nightmare. *Confidently wrong* is
  the trap of a capable model.
- **Guardrail 1 — the contract test AI can't rewrite (pillar 2: drivers).** The
  fix: define the contract first — an `IBrowser` interface and one shared
  contract test suite (`browser.test.ts`, exposed as `testBrowser({name})`) that
  *every* driver must pass. AI then implements each of the four drivers
  (puppeteer, playwright, webdriverio, selenium-webdriver) **without touching the
  tests**. One test file, four implementations, the test as a specification the
  assistant cannot argue away. Lesson line: **"AI doesn't need more freedom, it
  needs better constraints."** → first spoke on the wheel.
- **Guardrail 2 — ADRs as the strongest lever (pillar 4).** 14 short decision
  records; the index *maps each source file to the ADR that governs it*, so there
  is no guessing which decision a change falls under, and `CLAUDE.md` points
  every session at it. Three effects: AI stops reinventing decisions; reviews ask
  "does this honor the decision?" not just "does this look right?"; and
  docs/ADRs keep each other honest via the `/doc-review` routine (catches
  *conflicts* — a drifted default, a removed option the doc still cites — the
  dangerous kind that actively mislead). → second spoke.
- **THE HERO — write the spec once (pillar 1).** This is the centerpiece and
  gets the most air. An option is **not** code — it is `docs/options/<name>.md`
  with frontmatter (type, default, keywords, relations). From that single file,
  `make options` generates: CLI parsing/validation (`options.ts`), the in-browser
  agent config (`agent/Configuration.ts`), validators/derivations, the human docs
  site (mkdocs renders the body), and the MCP knowledge entity (`kb-index.json`).
  **Five artifacts, one source.** The `/add-option` skill *enforces* the
  direction: you write the doc, then regenerate — never edit the generated code.
  Pay off the Act 1 `start` collision: a typed, generated source makes that silent
  name clash impossible at design time. This is the reserved **live-demo slot**
  (add an option, run `make options`, watch five files change) — narrated with a
  pre-captured diff until/unless a live demo is built. → the hub of the wheel is
  now explicit.
- Round out with two transferable `AGENT_BEHAVIOR.md` rules that carried weight:
  *defend only against reachable states* (no guard without a named reachable
  path), and *tests-first* ("fix the bug" → "write the failing test, then pass
  it"). State the division of labor: **AI writes UIs, boilerplate, converters,
  first-draft tests; critical paths are ADR-designed and tightly reviewed;
  everything is reviewed against a written decision.**

### Act 3 — When the consumer is an AI (~9 min) · AI as consumer and judge

The same documents now face *outward* to AI, in two moves:

- **Traces designed for AI to read (pillar 3).** Resolve Act 1's "tracing you
  had to earn": v6 writes one structured, queryable trace by default. The quality
  loop: when something failed, the first step was to ask AI to troubleshoot *from
  the trace*. If the assistant couldn't reach a diagnosis, **the trace was
  reworked, not the query.** The LLM is used as a judge of whether the
  observability is good enough — and that feedback loop steadily raised trace
  quality. → spoke: AI-as-consumer feeds back into the source.
- **Docs for machines — the MCP server (pillar 5a).** `ui5-test-runner --mcp`
  serves the same markdown KB over the Model Context Protocol with two tools:
  `list_topics` (structure + frontmatter as JSON) and `get_topic` (content,
  frontmatter stripped), plus instructions telling the client to treat the docs
  as **authoritative** — the difference between an assistant guessing from
  training data and answering from the current, correct docs. Motivation beat: in
  the AI era, users don't read migration guides, they *ask an assistant*; the docs
  must be *reachable* by those tools.
- **How do you know the docs actually work? LLM-as-judge (pillar 5b).** Classic
  testing asserts a string; LLM output breaks that. Each case is a `config.toml`:
  a `[user]` question, a `[files]` block simulating the project, and `[expected]`
  plain-language criteria. Two harnesses: a **query** harness (a deliberately weak
  model — if a weak model gets there, the *docs* did the work, not cleverness) and
  a **judge** harness (strict, literal, per-criterion verdict). Both are noisy, so
  **repeat the whole cycle** (`--repeat 5`): 0/5 = a real documentation gap;
  mixed (e.g. 3/5) = present but not reliably *findable*. The working rule: fix
  cases that fail more than once; the fix is usually tiny — add a frontmatter
  keyword, a cross-reference, or rewrite a summary so the question maps to it.
  → spoke: AI-as-judge closes the loop back onto the source.

### Close — the flywheel and the role shift (~5 min)

- **Complete the wheel.** The hub is one markdown+frontmatter document. Spokes:
  docs→code, docs→humans, docs→AI-builder (skills + contract tests + ADRs),
  docs→AI-consumer (MCP), AI-judge→docs (traces + TOML harness). The single
  source of truth is not reused five ways — it is the hub of a **self-improving
  cycle**. v5 was the broken wheel: no hub, so code, docs, and tests drift and
  silently lie.
- **The role shift (the "so what for me").** The developer stops hand-writing the
  code and starts writing the things that *constrain* the AI: the specs (markdown
  options), the contract tests, the ADRs, and the judge criteria. That is the
  transferable reframe of the job.
- **Takeaways (the article's four lines):** sustainability was the goal, the
  refactor only served it; give AI constraints, not freedom (ADRs the best
  lever); document for the AI, not just humans, then expose it authoritatively;
  let an LLM judge prove the docs work, and repeat to separate a real gap from
  noise.

## Time budget summary

| Act | Content | Minutes |
|-----|---------|---------|
| 1 | The tired tool (villain) | 8 |
| 2 | Building with AI + the betrayal + HERO | 18 |
| 3 | When the consumer is an AI | 9 |
| Close | Flywheel + role shift + takeaways | 5 |

Trim order if running long: Act 3's MCP mechanics first, then Act 1's
Chrome/localhost point. Never trim the hero beat or the flywheel close.

## What is left to the builder (the speaker)

- Exact slide design, visual style, and the progressive flywheel artwork.
- Whether to build the one live demo and, if so, its precise script and fallback
  (the structure reserves the slot either way).
- Which code snippets to show on screen vs. describe (candidates named per beat).
- Speaker-note wording and the final cold-open phrasing of the `start` anecdote.
- Tone polish and whether to reuse the teaser copy below verbatim in the CFP.

## Teaser / abstract (approved copy)

For the CFP, program listing, and promotion. First-person, public/recorded.

### Title options

1. **Building with AI without losing control** — *how I rewrote a tool 100 teams depend on* (recommended, with option 3 as subtitle)
2. **The code that lied quietly: rebuilding ui5-test-runner with AI as a guardrailed collaborator**
3. **One markdown file, five jobs: giving AI a single source of truth**

### One-line hook (program grid)

> A tool 100 teams run in CI had quietly stopped being enjoyable to maintain. I rebuilt it with an AI assistant — here's where it saved weeks, where it was confidently wrong, and the one humble idea that kept the whole thing trustworthy.

### Abstract (~190 words)

`ui5-test-runner` gets ~20,000 downloads a week and a hundred teams rely on it in CI. It also *worked* — it was just tired: a 500-line option parser where adding one flag silently collided with an internal timestamp and reported wrong timings for hours. Code that doesn't crash. It just lies.

This is the honest story of rebuilding it with an AI assistant. AI saved real weeks on the boring, safe parts — and was dangerously, *confidently* wrong on the parts that mattered, shipping plausible, clean code full of subtle race conditions. The fix wasn't to trust it more or less. It was to give it better constraints.

I'll show the ones that worked: contract tests the AI isn't allowed to rewrite, Architecture Decision Records that stop it reinventing your decisions, and the idea at the center — **an option isn't code, it's a markdown document**, and from that one file you generate the CLI, the validators, the docs, *and* a knowledge base an AI can read. Then I'll flip it: how do you test documentation when the reader is a machine?

You'll leave with patterns you can apply to your own project on Monday.

### What you'll take away

- **Give AI constraints, not freedom** — the single lever (ADRs) that stopped it reinventing decisions, and why a written decision is sharper to review against than "does this look right?"
- **One source of truth, many outputs** — spec in markdown+frontmatter, generate the rest; a whole class of silent bugs becomes impossible by design.
- **Contract tests as a spec the AI can't argue away** — one test file, four driver implementations.
- **Test your docs when an LLM is the reader** — an LLM-as-judge harness with repeat-runs that tells a real documentation gap from noise.

## Submission (ecosystem template)

# Ecosystem: Building with AI without losing control

## Abstract

`ui5-test-runner` gets ~20,000 downloads a week and a hundred teams rely on it in
CI. It *worked* but it was also *exhausting* to maintain. After years of adding
features, the codebase had quietly become something no one wanted to touch.
Traces you had to switch on and re-run just to get them.
And the browser model was so heavy that teams told me Karma was faster for unit tests...
and they were right.

This talk is the honest story of rebuilding it (version 6, a full TypeScript
rewrite) *with* an AI assistant, without handing over the wheel. AI saved real
weeks on the boring, safe work — scaffolding, format converters, first-draft
tests. It was also dangerously, *confidently* wrong on the parts that matter,
shipping plausible, clean code full of subtle race conditions. The lesson:
**AI doesn't need more freedom, it needs better constraints.**

I'll show the constraints that worked, and that transfer to any project:
- **One source of truth.** An option isn't code you edit — it's a markdown
  document with frontmatter. From that single file you generate the CLI, the
  validators, the human docs, *and* a knowledge base an AI can read. A whole
  class of silent bugs becomes impossible by design.
- **Contract tests the AI can't rewrite** — one test file, four driver
  implementations.
- **Architecture Decision Records** that stop the AI reinventing decisions and
  give you something concrete to review against.
- Then the flip side: when your documentation's reader is a *machine*, how do
  you test that it actually works? An LLM-as-judge harness with repeat-runs that
  separates a real documentation gap from noise.

You don't need to use UI5 or this tool to benefit. You leave with patterns you
can apply to your own project on Monday — and a reframe of what a developer's job
becomes when AI writes the code: you write the specs, the tests, the decisions,
and the criteria that keep it honest.

## Speaker

I'm Arnaud Buchholz, Application Engineering Expert at SAP for the last 12 years,
a good chunk of them in UI5. I've spoken at UI5con and Devtoberfest, co-authored
*Testing SAPUI5 Applications* and *Clean SAPUI5*, and I'm the principal maintainer
of `ui5-test-runner`: an open-source tool a hundred internal and external teams
run in their CI pipelines. Quality engineering and testing are my area: I've spent
years on how you make UI5 applications genuinely testable, and more recently on how
you build and maintain a tool at that scale *with* AI in the loop without letting
quality slip. This talk is the hard truth: what helped, what burned me, and the
guardrails that made the difference.

## How to get involved

`ui5-test-runner` is open source and actively maintained, come kick the tires:

- **Try it:** `npm install -g ui5-test-runner`, point it at your UI5 test suite.
  See [npmjs.com/package/ui5-test-runner](https://www.npmjs.com/package/ui5-test-runner).
- **Explore / report / contribute:** the repo is
  [github.com/ArnaudBuchholz/ui5-test-runner](https://github.com/ArnaudBuchholz/ui5-test-runner)
  — issues and PRs welcome; start with `CONTRIBUTING.md`. The 14 ADRs under
  `docs/adr/` are the map of how the project is meant to evolve, so a contribution
  has something concrete to align with.
- **Use the MCP server yourself:** run `ui5-test-runner --mcp` and point your AI
  assistant at it: the docs answer migration and configuration questions
  directly. Feedback on where it falls short is especially valuable.
- **Steal the patterns:** the single-source-of-truth option docs, the contract
  test suite, and the LLM-as-judge harness are all in the open repo to copy into
  your own project.
- **Feedback loop:** for a tool this many teams depend on, feedback *is* the
  point, tell me what breaks or what's missing.

## Learning Recommendation

**Book:** [*Clean SAPUI5*](https://community.sap.com/t5/technology-blog-posts-by-sap/clean-sapui5/ba-p/13530692)
— readable, maintainable code is the foundation of sustainable development.
Building on *Clean Code* (Robert C. Martin) and other best-practice sources, it is
a guide to cleaner JavaScript and SAPUI5 that boosts quality, maintainability, and
testability — the same end this whole rebuild served.

**Blog post:** 
- [*reserve: testing UI5*](https://arnaud-buchholz.medium.com/reserve-testing-ui5-85187d5eb7f1)
  my original write-up of the concept behind `ui5-test-runner`, for the backstory
  of where this all started.
- Pair it with [*Building with AI without losing control: the ui5-test-runner v6 rewrite*](./2026-11%20Quality%20Newsletter.md) for the applied, AI-in-the-loop version.

**Podcast:** UI5ers live episodes on `ui5-test-runner`:
- [UI5ers live #44 — Exploring alternatives to UI5 Test Runner: UI5 Test Runner and wdio-qunit-service](https://www.youtube.com/watch?v=9yKep9YmYS4)
- [UI5ers live #64 — ui5-test-runner v6 + Easy-UI5 template updates](https://www.youtube.com/live/dX7QFpdoNn4)

**Kata / Hands-on:**
- *In the [repository](https://github.com/ArnaudBuchholz/ui5-test-runner):* add a new CLI option end-to-end using the `/add-option`
  workflow — write the markdown doc, run `make options`, and watch the CLI code,
  validators, docs, and knowledge base all regenerate from your one file.
- *Transferable:* pick a risky module in your own project. Write a one-page ADR
  for it and a contract test, *then* ask an AI assistant to implement it without
  touching the test. Notice how the review question changes from "does this look
  right?" to "does this honor the decision?"

**Specific Slack Channel for asking questions:**
- [ui5-test-runner/issues](https://github.com/ArnaudBuchholz/ui5-test-runner/issues)
