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

This is an independent project. Do not imply affiliation with, or endorsement
by, any vendor whose product this is comparable to. Do not use another
vendor's product name, logo, or trademark assets in the code, the interface,
or the documentation beyond naming what the project is comparable to.

## License

By contributing, you agree that your contributions are licensed under the MIT
license of this project.
