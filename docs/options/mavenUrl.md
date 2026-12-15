---
"#type": option
title: mavenUrl
type: url
summary: base URL of the Maven artifact repository; required when --use-pom is set
batchForwarded: yes
validation:
  - message: "mavenUrl requires usePom"
    conditions:
      - "usePom !== undefined"
relations:
  see-also:
    - options/usePom
---
# `--maven-url`

Base URL of the Maven artifact repository; required when `--use-pom` is set.

## Overview

| | |
|---|---|
| Type | [`url`](types/url.md) |
| Default | *none* |
| Config key | `mavenUrl` |
| Propagates to batch items | yes |

## Example

```bash
ui5-test-runner --use-pom --maven-url https://repo.example.com/nexus/content/groups/public
```
