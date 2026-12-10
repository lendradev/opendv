---
title: Installing Open Data Visualizer
date: 2026-12-10
status: draft
---

# Installing Open Data Visualizer

OpenDV is not released yet. This page describes how to get a running copy
today, and where the packaged builds will live once there is a release.

## From source

Prerequisites:

- [Flutter](https://docs.flutter.dev/get-started/install) 3.44.6 or newer,
  with the Dart SDK it ships with
- The Linux desktop build dependencies Flutter requires (GTK, Clang, CMake,
  Ninja, and the standard X11 development packages)
- Git

```bash
git clone https://github.com/lendradev/opendv.git
cd opendv
source tool/env.sh
flutter pub get
flutter run -d linux
```

### Build environment

`tool/env.sh` points the Flutter and pub caches at an external drive when one
is available, keeping build artifacts off the internal disk. The cache root is
configurable:

```bash
cp tool/env.example tool/env.local
# edit tool/env.local and set OPENDV_CACHE_ROOT to your external drive
```

If the cache root does not exist, the script falls back to the default Flutter
and Dart cache locations, so a single-disk machine needs no setup. The
script never modifies your shell profile.

## Packaged builds

No release artifacts exist yet. When they do, they will be published on the
[Releases page](https://github.com/lendradev/opendv/releases) for Linux, macOS,
and Windows.

## Supported platforms

| Platform | Status |
|---|---|
| Linux | primary target |
| macOS | not yet tested |
| Windows | not yet tested |

Development and automated testing currently target Linux only. The other two
platforms are not exercised locally, so platform-specific issues may not be
caught before a release.

## Troubleshooting

**The build fails on a missing library.** Flutter's Linux desktop build needs
the X11 and GTK development packages. Install them through your distribution's
package manager, following the
[Flutter Linux setup guide](https://docs.flutter.dev/platform-integration/linux/desktop).

**Downloads are slow or fill the internal disk.** Set `OPENDV_CACHE_ROOT` to a
path on an external drive before running `source tool/env.sh`.

**A package download fails.** The pub cache may be holding a partial download.
Clear it with `flutter pub cache clean` and retry.
