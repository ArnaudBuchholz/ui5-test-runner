---
"#type": option
title: usePom
type: boolean
summary: before starting the server, read pom.xml relative to --cwd, download Maven dependency sources, and inject them as --lib entries
batchForwarded: yes
validation:
  - message: "usePom requires mavenUrl"
    conditions:
      - "!usePom || mavenUrl !== undefined"
relations:
  see-also:
    - options/mavenUrl
    - options/lib
---
# `--use-pom`

Before starting the server, read `pom.xml` relative to `--cwd`, download Maven dependency sources, and inject them as `--lib` entries.

## Overview

| | |
|---|---|
| Type | [`boolean`](types/boolean.md) |
| Default | *none* |
| Config key | `usePom` |
| Propagates to batch items | yes |

## Details

When set, the runner reads `pom.xml` in the current working directory, queries the Maven repository configured via `--maven-url` for each `<dependency>`, downloads the sources ZIP, caches it under `~/.cache/ui5-test-runner/maven/<artifactId>/<version>/`, and prepends the resulting paths to `--lib` automatically.

Requires `--maven-url` to be set.

## Example

```bash
ui5-test-runner --use-pom --maven-url https://repo.example.com/nexus/content/groups/public
```
