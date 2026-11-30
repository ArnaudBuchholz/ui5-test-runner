---
"#type": option
title: ui5CdnUrl
type: string
summary: URL template for downloading the SAP UI5 SDK; {version} is replaced by the version given to --ui5
default: "'https://tools.hana.ondemand.com/additional/sapui5-rt-{version}.zip'"
defaultLabel: SAP tools CDN URL template
batchForwarded: yes
relations:
  see-also:
    - options/ui5
---
# `--ui5-cdn-url`

URL template for downloading the SAP UI5 SDK; `{version}` is replaced by the version given to `--ui5`.

## Overview

| | |
|---|---|
| Type | [`string`](types/string.md) |
| Default | `'https://tools.hana.ondemand.com/additional/sapui5-rt-{version}.zip'` |
| Config key | `ui5CdnUrl` |
| Propagates to batch items | yes |

## Details

Used when `--ui5` is set to a version number. The `{version}` placeholder is replaced with the version string before downloading.

## Example

```bash
ui5-test-runner --ui5 1.120.0 --ui5-cdn-url https://my-mirror.internal/sapui5-rt-{version}.zip
```
