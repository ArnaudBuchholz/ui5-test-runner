---
"#type": option
title: httpProxy
type: url
summary: HTTP proxy URL forwarded to the browser driver
batchForwarded: yes
keywords:
  - browser
  - capabilities
validation:
  - message: "httpProxy is not supported with puppeteer + firefox"
    conditions:
      - "driver !== 'puppeteer' || browser !== 'firefox'"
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
| `playwright` | Native `proxy: { server }` launch option (all browsers) |
| `webdriverio` | `--proxy-server=<url>` Chrome flag |
| `selenium-webdriver` | `--proxy-server=<url>` Chrome flag |

Puppeteer with Firefox does not support this option (Chrome flags are not forwarded to Firefox).

## Example

```bash
ui5-test-runner --http-proxy http://proxy.corp.example.com:8080
ui5-test-runner --http-proxy http://user:pass@proxy.corp.example.com:8080
```
