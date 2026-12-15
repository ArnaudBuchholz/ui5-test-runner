---
"#type": option
title: coverage
type: boolean
summary: enable code coverage
keywords:
  - coverage
  - nyc
  - istanbul
validation:
  - message: "at least one of webapp or coverageSourceDir must be set"
    conditions:
      - "!coverage || webapp !== '' || coverageSourceDir !== ''"
relations:
  affects:
    - modes/legacy
    - modes/remote
  see-also:
    - coverage
    - options/webapp
    - options/coverageSourceDir
    - options/coverageSettings
---
# `--coverage`

Enable code coverage.

## Overview

| | |
|---|---|
| Type | [`boolean`](types/boolean.md) |
| Default | *none* |
| Config key | `coverage` |

## Details

When set, ui5-test-runner instruments source files, collects `window.__coverage__` data from each test page, and generates a coverage report after all pages complete.

Coverage is always opt-in and must be enabled explicitly — it is never activated by default regardless of mode.

### Remote mode requirement

In **remote mode** (`--url`), enabling `--coverage` alone is not enough. The runner does not download source files from the remote server — you must also set [`--coverage-source-dir`](./coverageSourceDir.md) to the local directory containing your application sources (typically `.` when using `@ui5/middleware-code-coverage`). Without it, `nyc` has no sources to map coverage data against and the report will be empty.

See the [Coverage extraction](../coverage.md) article for the full remote mode setup, including the `ui5.yaml` middleware configuration and `.nycrc.json` options.

## Example

```bash
ui5-test-runner --coverage
ui5-test-runner --coverage --coverageCheckLines 80
```
