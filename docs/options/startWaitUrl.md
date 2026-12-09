---
"#type": option
title: startWaitUrl
type: url
summary: URL to poll after the start command is executed
validation:
  - message: "requires start"
    conditions:
      - "start !== undefined"
implies:
  - when: "(start !== undefined) && (startWaitUrl === undefined) && (url !== undefined)"
    set:
      startWaitUrl: "url[0]"
keywords:
  - poll
  - healthcheck
  - ready
relations:
  affects:
    - modes/legacy
    - modes/remote
  see-also:
    - options/start
    - options/startWaitMethod
    - options/startTimeout
---
# `--start-wait-url`

URL to poll after the start command is executed.

## Overview

| | |
|---|---|
| Type | [`url`](types/url.md) |
| Default | first `--url` when `--start` is set (otherwise *none*) |
| Config key | `startWaitUrl` |

## Details

Once the start command is spawned, the runner polls this URL until it responds with a successful HTTP status (any 2xx, i.e. a `fetch` response whose `ok` flag is true), using the method defined by `startWaitMethod`. The polling continues until success or until `startTimeout` is reached.

When `--start` is set and `--start-wait-url` is omitted, it defaults to the first `--url`, so a server-plus-tests configuration waits for the server to become reachable before the first test page is fetched. If `--start` is set but no `--url` is given, no URL is polled and the runner proceeds immediately after spawning the start command.

Requires `--start` to be configured.

## Example

```bash
ui5-test-runner --start "node server.js" --start-wait-url http://localhost:3000/health
ui5-test-runner --start "node server.js" --start-wait-url http://localhost:3000/ --start-wait-method HEAD --start-timeout 60000
```
