# Release checklist

A release is a promise: the software works, it is safe to run, it is safe to
redistribute, and it does not surprise anyone about data.

Work through this before tagging a release. A box that cannot be ticked is a
blocker, not a note.

## Build and code health

- [ ] The production build succeeds with no errors.
- [ ] The type check passes with no errors.
- [ ] The test suite passes.
- [ ] There are no uncommitted changes on the release branch.
- [ ] The lockfile is committed and every dependency is pinned to an exact
      version.
- [ ] No dependency in the lockfile points at a prerelease tag.
- [ ] The bundle size is measured, not assumed, and recorded in the release
      notes.
- [ ] The tool that drives the browser tests is the version the repository
      asks for, and the browser it drives is the version that tool fetches.
      The browser is not part of the lockfile, so it is not covered by the
      audit, and a change in it changes what the visual tests prove.

## Performance

- [ ] The initial page load does not wait for the analysis engine. The
      interface is usable while the engine loads.
- [ ] The engine runs in a Web Worker, not on the main thread.
- [ ] Selecting a visual re-renders that visual's properties only, not the
      whole canvas.
- [ ] Nothing does expensive work synchronously on every keystroke, drag, or
      pointer move.
- [ ] Animation uses transforms and opacity, respects
      `prefers-reduced-motion`, and does not run in an unfocused tab.
- [ ] The application still works on a slow machine and a small screen.

## Data and privacy

- [ ] Opening a file never sends its contents over the network.
- [ ] Database credentials are not logged, not sent anywhere, and never
      appear in a URL.
- [ ] There is no telemetry, tracking, or analytics of any kind.
- [ ] No third-party script, font, or stylesheet is loaded from a remote host.
- [ ] The Content Security Policy forbids inline script and remote
      connections.
- [ ] Untrusted file content is never rendered as markup.
- [ ] The privacy policy matches the behaviour of this build. If a feature
      changed what leaves the device, the policy changed with it.

## Legal

- [ ] Every shipped dependency is MIT, Apache-2.0, BSD, ISC, or OFL licensed.
- [ ] Nothing copyleft is distributed.
- [ ] The font is bundled from the OFL package and its licence notice is
      distributed with it.
- [ ] The third-party notices are in the export, in `licences/`, and the
      index names every notice beside it. The build fails if any are
      missing.
- [ ] The compiled CSS contains no reference to Segoe UI, Consolas, or
      Bahnschrift. The build fails if any of them appear.
- [ ] No Office or Fabric icon pack was fetched into the bundle.
- [ ] No vendor sample data files are in the repository.
- [ ] No proprietary binary format internals are reproduced.
- [ ] The product name, domain, icon, and logo use no other vendor's
      product names or brand assets.
- [ ] The description does not call the project a clone, copy, or replica.
- [ ] The non-affiliation statement is present in the README.

## Accessibility

- [ ] Everything is keyboard operable.
- [ ] Contrast meets AA.
- [ ] Every region handles the empty, loading, and error states.
- [ ] Light and dark mode both work.
- [ ] The interface announces the selected visual to a screen reader.

## Documentation

- [ ] The README describes what the release actually does.
- [ ] The install guide works from a clean machine.
- [ ] The usage guide matches the interface in this build.
- [ ] The terms of service and privacy policy are current.
- [ ] The release notes say what changed, and flag every breaking change.

## Release

- [ ] The version is bumped.
- [ ] The release is tagged and the notes are written.
- [ ] The tag is pushed.
- [ ] The application is deployed and the deployed build is smoke-tested.
- [ ] The deployed build is the same build that was tested.

## After the release

- [ ] The deployed version is opened once, end to end, by someone who did not
      build it.
- [ ] The release notes are checked against what the release actually
      contains.
