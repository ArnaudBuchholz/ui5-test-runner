---
"#type": option
title: httpProxy
type: url
summary: HTTP proxy URL forwarded to the browser driver
batchForwarded: yes
keywords:
  - browser
  - capabilities
relations:
  see-also:
    - options/browserOptions
    - options/browser
---
# `--http-proxy`

HTTP proxy URL forwarded to the browser driver.

## Overview

| | |
|---|---|
| Type | [`url`](types/url.md) |
| Default | *none* |
| Config key | `httpProxy` |
| Propagates to batch items | yes |

## Details

When set, ui5-test-runner configures the browser driver to route HTTP requests through the given proxy.

Driver support:

| Driver | Mechanism |
|---|---|
| `puppeteer` (Chrome) | `--proxy-server=<url>` Chrome flag |
| `puppeteer` (Firefox) | `network.proxy.*` Firefox preferences |
| `playwright` (Chromium) | Native `proxy: { server }` launch option |
| `webdriverio` | `--proxy-server=<url>` Chrome flag |
| `selenium-webdriver` | `--proxy-server=<url>` Chrome flag |

## Example

```bash
ui5-test-runner --http-proxy http://proxy.corp.example.com:8080
ui5-test-runner --http-proxy http://user:pass@proxy.corp.example.com:8080
```
