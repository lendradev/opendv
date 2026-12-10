---
title: Installing Open Data Visualizer
date: 2026-12-10
status: draft
---

# Installing Open Data Visualizer

OpenDV is not released yet. This page describes how to get a running copy
today, and where the packaged images will live once there is a release.

## Requirements

- Docker with the Compose plugin
- Enough disk for the data you will load, plus the database

Nothing else. The application, its web server, and its database all run in
containers.

## Run from source

```bash
git clone https://github.com/lendradev/opendv.git
cd opendv
docker compose up -d
```

The application is then reachable on the port the compose file publishes.

To follow the logs:

```bash
docker compose logs -f
```

To stop it:

```bash
docker compose down
```

## Data and persistence

Your data and the database live in a volume. `docker compose down` keeps it;
`docker compose down -v` deletes it. Back up the volume directory if the data
matters to you.

Projects are stored as plain, inspectable files, so you can copy them out of
the volume and read them in a text editor.

## Packaged images

No release artifacts exist yet. When they do, they will be published on the
[Releases page](https://github.com/lendradev/opendv/releases) and usable
directly:

```bash
docker compose -f docker-compose.release.yml up -d
```

## Supported platforms

| Platform | Status |
|---|---|
| Linux | primary target |
| macOS | runs under Docker Desktop, not tested |
| Windows | runs under Docker Desktop, not tested |

Development and automated testing currently target Linux only. The other two
platforms are not exercised locally, so platform-specific issues may not be
caught before a release.

## Troubleshooting

**The container exits immediately.** Check `docker compose logs`. A missing
volume permission or a port already in use is the usual cause.

**Port already in use.** Change the published port in the compose file.

**Out of disk.** The database and the loaded data both live in the volume.
`docker compose down -v` clears it, but that also deletes your data.
