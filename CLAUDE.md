# Open Data Visualizer - Development Guide

Guidance for Claude Code and other coding agents working in this repository.

This file describes *this* project: how to build it, how its code is laid out,
and the conventions that apply here. If a rule here is generic advice you would
give any project, it does not belong here.

## Project status

OpenDV is in early development. There is no application code yet. The stack
table below is filled in as decisions are made - until then, check the
configuration files in the repository rather than guessing.

| Area | Status |
|---|---|
| Desktop shell | decided: Flutter |
| Core architecture | decided: dashboard runtime with a swappable semantic layer |
| Frontend framework | in progress |
| Data / query engine | in progress |
| Formula language | in progress - the open question that shapes the architecture |
| Implementation | not started |

## Repository layout

```
opendv/
├── CLAUDE.md            # this file
├── CONTRIBUTING.md      # contributor-facing guide
├── LICENSE
├── README.md
├── docs/                # user-facing documentation
├── src/                 # application source
├── tests/
└── tool/                # build and environment helpers
```

**Read `docs/README.md` before creating a new document.** It indexes what
already exists, and duplicate documents are the most common waste in this repo.

## Git workflow

`main` is the stable branch. Work happens on feature branches and lands through
pull requests.

1. Branch from an up-to-date `main` with a descriptive name:
   `feat/engine-time-intelligence`, `fix/query-decimal-cast`, `docs/install-guide`.
2. Commit in small logical units with [Conventional
   Commits](https://www.conventionalcommits.org/) messages:
   `feat(engine): add YEAROVERYEAR time intelligence`.
3. Open a pull request against `main` describing what changed and why.
4. Never force push. Commits are squashed on merge, so intermediate commits
   should stay readable rather than tidy.
5. Keep pull requests focused. Unrelated changes go in a separate pull request.

Commit messages explain *why*, not *what* - the diff already shows what.

## Before you write code

1. Read the surrounding code before writing. Locate with a targeted search,
   then read the function or module you are changing and its direct callers.
   Do not dump whole files into context.
2. Read `docs/` for the user-facing behaviour you are changing, and update it
   in the same change.

## Documentation

The public documentation is user-facing: how to install, how to use, how to
contribute. It is written in English.

Keep it that way. Internal design notes, planning documents, and research
material belong outside the repository, not in `docs/`. If a document explains
*how we decided something* rather than *how to use the software*, it does not
belong in this repository.

Front matter:

```yaml
---
title: ...
date: YYYY-MM-DD
status: draft | approved | done
---
```

## Conventions

### Code

- Match the surrounding code. Do not reformat, rename, or reorder code you are
  not changing - it buries the real change in the diff.
- Comments explain *why* the code is written that way, not what it does. The
  code says what it does.
- Prefer deleting code to adding conditions around it.
- Error handling is explicit. A failure the user can cause should produce a
  message that tells them what to do next, not a stack trace.

### Dependencies

- Pin exact versions. No `^`, `~`, `latest`, or `*`.
- Every dependency must be compatible with this project's MIT license. Check
  the license before adding, not after.
- A new dependency needs a note in the pull request explaining why the
  standard library or an existing dependency does not cover it.
- Check the advisories for anything added before it ships.

### Security

- Never commit credentials, tokens, `.env` files, or real personal data.
  Provide `.env.example`.
- Parameterize every query. Never build SQL by string concatenation with user
  or file input.
- This app reads files the user opens. Treat every path as untrusted input and
  validate it before use.
- The UI layer renders data the user opened. Do not render untrusted file
  content as markup.

### Tests

- A behavior change comes with a test. A security fix comes with a regression
  test that fails without the fix.
- Test the behavior through the public interface, not the internals.
- Tests must not depend on network access or on the user's home directory.
- Visual output is verified with image comparison. See `docs/` for the testing
  setup.

### UI

- Keyboard operable, AA contrast, and every state covered: empty, loading,
  error, and partial data.
- Light and dark mode both have to work.
- Reuse the existing components. Do not add a second way to do the same thing.

## Build environment

Flutter and pub caches can live on an external SSD instead of the internal
drive. The cache root is configurable, so the project does not assume any
particular mount point:

```bash
source tool/env.sh
```

`tool/env.sh` reads `OPENDV_CACHE_ROOT`. Set it in `tool/env.local` (copy
`tool/env.example`) or in your environment. If the root does not exist, the
script falls back to the default Flutter/Dart cache locations, so a
contributor on a single-disk machine is not blocked.

Do not write to `~/.zshrc` or any other shell profile to configure this. The
committed `tool/env.sh` is the single place the paths are set.

## Testing

Local development and CI run on **Linux only**. Do not simulate or set up
macOS or Windows environments locally.

## Definition of done

- Build, lint, type-check, and the relevant tests pass. If a check could not
  be run, say so explicitly rather than implying it was.
- The behavior is tested.
- `docs/` and the user-facing documentation are updated.
- No secrets, credentials, or real personal data anywhere in the diff.

## Reporting back

Keep it short: what was done, which paths changed, what verification was run,
assumptions you had to make, and one concrete next step.
