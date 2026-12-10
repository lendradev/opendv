# Contributing to Open Data Visualizer

Thanks for your interest. OpenDV is early: the project is currently in the
planning and research phase, so most contributions right now are discussion,
research, and documentation rather than code.

## Getting oriented

1. Read [README.md](README.md) for what the project is and the design
   principles.
2. Read [CLAUDE.md](CLAUDE.md) for the repository conventions.
3. Browse [`docs/`](docs/) for research reports and architecture decisions, and
   [`plans/`](plans/) for the current roadmap.

## Where to help

| Contribution | Where it goes |
|---|---|
| Reporting a bug | GitHub Issues. Include the OS, the OpenDV version, and a minimal data file if the bug involves data. |
| Feature discussion | GitHub Discussions, before code. Open an issue first so it is searchable. |
| Research | `docs/research/`. Cite your sources, mark what you verified. |
| Code | Pick an open task from `plans/`, comment to claim it, then open a draft PR. |

## Development principles

These apply to all pull requests.

1. **Smallest correct change.** Match the surrounding code style. Do not
   reformat or rename code you are not changing.
2. **Explain the why.** The commit message and comments should carry the
   reasoning the code cannot show.
3. **Pin your dependencies.** Exact versions only. No `^`, `~`, `latest`, `*`.
   Every new dependency needs a note on why it is needed and what it pulls in
   transitively.
4. **No secrets.** Never commit credentials, tokens, `.env` files, or real
   personal data. Provide `.env.example` instead.
5. **Tests with behavior.** A behavior change comes with a test. A security
   fix comes with a regression test.
6. **Respect the license.** All dependencies must be compatible with the MIT
   license of this project. Flag any copyleft dependency before using it.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(engine): support time-intelligence functions
fix(query): preserve decimal type across joins
docs(research): add connector comparison matrix
```

## Reporting security issues

Do not open a public issue for a security vulnerability. Use GitHub's private
vulnerability reporting on this repository.

## Privacy and data

OpenDV processes data in the browser. That is a design constraint, not an
implementation detail:

- Nothing in the application may transmit user data to a server, a
  third-party service, or an analytics endpoint.
- Do not add telemetry, tracking, or advertising of any kind.
- Do not add a dependency that phones home. If a dependency is needed, verify
  what it does with the network.
- Content Security Policy must stay strict. The app runs with the user's data
  in the page.

See [PRIVACY.md](PRIVACY.md) for the policy this implements.

## Independence

This project is developed independently of Microsoft. Contributors must not:

- copy Microsoft's source code, documentation prose, UI assets, icons, sample
  files, or brand assets into this repository;
- decompile, disassemble, or otherwise inspect Microsoft binaries;
- use "Power BI", "Microsoft Power BI", "Fluent", or other Microsoft product
  names in the project's own name, package names, domain, or branding;
- describe this project as a "clone", "copy", "replica", or "unofficial
  version" of a Microsoft product.

Referring to a Microsoft product by name in an issue, a comparison, or a
commit message is fine, as long as it is factual and does not suggest
affiliation. When you propose a feature, say where the behaviour comes from:
a public standard, public documentation, or your own design decision.

## Provenance

Every implemented behaviour traces to one of three sources: a public
standard, public documentation, or an original design decision. Say which, in
the pull request. Behaviour described in public documentation is fair to
implement; the text of that documentation and the visual assets of the product
are not, and neither is anything copied from a binary.

Do not ship vendor sample data files. Do not reproduce a proprietary binary
file format's internals.

The same rules apply to fonts and icons: a font or asset that is not openly
licensed for redistribution does not belong in this project, even when it
looks like a natural fit for the design.

## License

By contributing, you agree that your contributions are licensed under the MIT
license of this project.
