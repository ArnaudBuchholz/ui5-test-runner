---
"#type": option
title: retry
type: integer
typeModifiers:
  - positive
summary: re-run a page that fails for any reason up to N times, reporting it flaky if a later attempt passes
default: "0"
batchForwarded: yes
keywords:
  - reliability
  - retry
  - rerun
  - flaky
  - attempts
relations:
  affects:
    - modes/legacy
    - modes/remote
    - modes/batch
---
# `--retry <n>`

Re-run a page that fails for any reason up to N times, reporting it flaky if a later attempt passes.

## Overview

| | |
|---|---|
| Type | [`integer`](types/integer.md) (positive) |
| Default | `0` |
| Config key | `retry` |
| Propagates to batch items | yes |

## Details

A page that fails for any reason — a failing assertion, a timeout, a failed load, a browser crash, or an unexpected error — is re-run up to N times before it is finally marked failed.

A page that fails and then passes on a later attempt is reported as `flaky`, and the run's flaky count is surfaced in the summary. `--retry 0` (the default) disables retrying.

Browser-crash recovery (relaunching the browser before a retry) is supported with the `puppeteer` and `playwright` drivers. With the `webdriverio` and `selenium-webdriver` drivers a crash is retried as a generic failure without relaunching, so a crash-affected retry may not recover.

When [`--debug-keep-browser-open`](debugKeepBrowserOpen.md) is set, a crashed browser is **not** relaunched between retries — the browser is deliberately left open for inspection, so crash recovery is disabled in that mode.

## Example

```bash
ui5-test-runner --retry 2
```
