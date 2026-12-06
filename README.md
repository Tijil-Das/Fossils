# 🦴 Fossils

Code that lived, learned, and retired.

This repo is a quiet museum for projects I once built but no longer maintain. Some were abandoned, some outgrew their purpose, and some simply did their job and were left behind. They're kept here as memory, with their **full commit history intact**.

## What's inside

| Folder | What it was | Status |
|--------|-------------|--------|
| [`Orbit/`](./Orbit) | Personal study command center (Electron desktop app) | Retired |
| [`DeepSeek-API/`](./DeepSeek-API) | Convert DeepSeek Web to API | Retired |

> Each folder was merged in with its original commits preserved, so `git log -- <folder>` shows its real story, not a single "added project" commit.

## How to explore

```bash
# See the full history of one project
git log --oneline -- Orbit/

# See who changed what, and when
git log --stat -- DeepSeek-API/
```

## Ground rules

- **No maintenance.** Nothing here is actively developed. Expect outdated dependencies and rough edges.
- **No guarantees.** Code may be broken, incomplete, or just plain bad. That's part of the charm.
- **Use at your own risk.** Don't run anything here without reading it first.
- **API keys are not included.** If a project needs credentials, you'll have to supply your own.

## Adding a new fossil

Don't copy files in and commit. Merge the old repo's history instead:

```bash
git subtree add --prefix=<folder-name> <path-or-url-to-old-repo> <branch>
```

Never use `--squash`; that's what erases the history.

## Why keep any of this?

Because old code is a record of what I tried, what I learned, and how I've grown. Sometimes a dead idea turns out to be the seed of a better one.

---

_Every project is a future fossil. These just got there first._
