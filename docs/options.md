---
"#type": concept
title: Options reference
summary: Current (v6) reference table of all options with CLI flags, shortcuts, and value types
keywords:
  - options
  - reference
  - cli
  - flag
  - v6
  - current
relations:
  supersedes:
    - v5_options
  see-also:
    - option_naming_conventions
---
# Options reference

|Option|CLI arg|CLI shortcut|Type|Description|
|---|---|---|---|---|
|[cwd](options/cwd.md)|--cwd|-c|fs-entry|set working directory|
|[webapp](options/webapp.md)|--webapp||fs-entry|base folder of the UI5 application|
|[testsuite](options/testsuite.md)|--testsuite||string|path of the testsuite file|
|[agentDetectionInterval](options/agentDetectionInterval.md)|--agent-detection-interval||timeout|initial polling interval when detecting a test framework after page load|
|[agentDetectionMaxInterval](options/agentDetectionMaxInterval.md)|--agent-detection-max-interval||timeout|maximum polling interval when detecting a test framework after page load|
|[agentDetectionTimeout](options/agentDetectionTimeout.md)|--agent-detection-timeout||timeout|maximum time to wait for a test framework to be detected after page load|
|[agentNoTestsTimeout](options/agentNoTestsTimeout.md)|--agent-no-tests-timeout||timeout|time to wait after QUnit.done fires with no tests before declaring the page done|
|[agentScreenshotTimeout](options/agentScreenshotTimeout.md)|--agent-screenshot-timeout||timeout|maximum time OPA waits for a pending screenshot before continuing|
|[alternateNpmPath](options/alternateNpmPath.md)|--alternate-npm-path||fs-entry|additional path the runner searches for npm packages after the local and global locations|
|[batch](options/batch.md)|--batch||string|batch item specification (folder, config file, or regex pattern)|
|[batchId](options/batchId.md)|--batch-id||string|identifier for the batch item|
|[batchLabel](options/batchLabel.md)|--batch-label||string|display label for the batch item|
|[batchOutput](options/batchOutput.md)|--batch-output||boolean|print output.txt for every batch item after execution, in alphabetical batch-id order|
|[batchTimeout](options/batchTimeout.md)|--batch-timeout|-bt|timeout|fails a batch item if it takes longer than this timeout|
|[browser](options/browser.md)|--browser|-b|chrome \| chromium \| firefox \| webkit \| edge \| safari|browser selection (per driver)|
|[browserBasicAuthPassword](options/browserBasicAuthPassword.md)|--browser-basic-auth-password||secret|password for HTTP basic authentication|
|[browserBasicAuthUsername](options/browserBasicAuthUsername.md)|--browser-basic-auth-username||string|username for HTTP basic authentication|
|[browserDevice](options/browserDevice.md)|--browser-device||string|emulate a Puppeteer-known device — sets the viewport, user agent, and touch support, overriding browser viewport width and height|
|[browserOptions](options/browserOptions.md)|--browser-options||json|browser-specific options (JSON)|
|[browserViewportHeight](options/browserViewportHeight.md)|--browser-viewport-height|-H|integer|height of the browser viewport in pixels|
|[browserViewportWidth](options/browserViewportWidth.md)|--browser-viewport-width|-W|integer|width of the browser viewport in pixels|
|[browserVisible](options/browserVisible.md)|--browser-visible|-V|boolean|control if the browser should be visible during the tests|
|[ci](options/ci.md)|--ci||boolean|forces CI mode (no interactive output)|
|[config](options/config.md)|--config||fs-entry|read options from a configuration file|
|[coverage](options/coverage.md)|--coverage||boolean|enable code coverage|
|[coverageCheckBranches](options/coverageCheckBranches.md)|--coverage-check-branches|-ccb|percent|minimum branch coverage threshold (0 = no check)|
|[coverageCheckFunctions](options/coverageCheckFunctions.md)|--coverage-check-functions|-ccf|percent|minimum function coverage threshold (0 = no check)|
|[coverageCheckLines](options/coverageCheckLines.md)|--coverage-check-lines|-ccl|percent|minimum line coverage threshold (0 = no check)|
|[coverageCheckStatements](options/coverageCheckStatements.md)|--coverage-check-statements|-ccs|percent|minimum statement coverage threshold (0 = no check)|
|[coverageRemoteInstrument](options/coverageRemoteInstrument.md)|--coverage-remote-instrument||regexp|resources sub-paths to instrument for coverage in remote mode|
|[coverageReportDir](options/coverageReportDir.md)|--coverage-report-dir|-crd|fs-entry|directory for the final coverage report|
|[coverageReporters](options/coverageReporters.md)|--coverage-reporters|-cr|string|istanbul-lib-report reporters to use|
|[coverageSettings](options/coverageSettings.md)|--coverage-settings|-cs|fs-entry|path to the Istanbul configuration file (.nycrc.json)|
|[coverageSourceDir](options/coverageSourceDir.md)|--coverage-source-dir||fs-entry|directory containing the source files used for coverage reporting|
|[coverageTempDir](options/coverageTempDir.md)|--coverage-temp-dir|-ctd|fs-entry|temporary directory for coverage data|
|[debugKeepBrowserOpen](options/debugKeepBrowserOpen.md)|--debug-keep-browser-open||boolean|keeps the browser open after the tests completed|
|[debugLog](options/debugLog.md)|--debug-log||string|output debug logs for given sources|
|[debugMcpLocalDocs](options/debugMcpLocalDocs.md)|--debug-mcp-local-docs||boolean|use local docs/ directory instead of fetching from GitHub (development only)|
|[debugNpmNoLocal](options/debugNpmNoLocal.md)|--debug-npm-no-local||boolean|Simulates a locally-absent package so the runner falls back to global or prefix resolution (development/testing only)|
|[driver](options/driver.md)|--driver|-d|puppeteer \| playwright \| webdriverio \| selenium-webdriver|driver selection|
|[dumpConfig](options/dumpConfig.md)|--dump-config||boolean|dump the resolved configuration as JSON and exit|
|[end](options/end.md)|--end||string|command to be executed after the tests|
|[endOverrideExitCode](options/endOverrideExitCode.md)|--end-override-exit-code||boolean|let the end command exit code override the runner result in both directions|
|[endTimeout](options/endTimeout.md)|--end-timeout||timeout|maximum waiting time for the end command to execute|
|[failFast](options/failFast.md)|--fail-fast|-f|boolean|stop the whole execution after the first failing page|
|[failOpaFast](options/failOpaFast.md)|--fail-opa-fast|-fo|boolean|stop the OPA page execution after the first failing test|
|[globalTimeout](options/globalTimeout.md)|--global-timeout|-t|timeout|limit the tests execution time, fail remaining pages if it takes longer than the timeout|
|[help](options/help.md)|--help||boolean|display the list of available options and exit|
|[if](options/if.md)|--if||string|skip execution if the expression evaluates to falsy|
|[ignoreUncaughtErrors](options/ignoreUncaughtErrors.md)|--ignore-uncaught-errors||boolean|do not fail the test when a page raises an uncaught error|
|[ignoreUnhandledRejections](options/ignoreUnhandledRejections.md)|--ignore-unhandled-rejections||boolean|do not fail the test when a page raises an unhandled promise rejection|
|[isolation](options/isolation.md)|--isolation||none \| context|per-page browser isolation strategy|
|[junitXmlFilename](options/junitXmlFilename.md)|--junit-xml-filename||string|filename for the JUnit XML report saved in the report directory|
|[lib](options/lib.md)|--lib||library-mapping|map a UI5 resources sub-folder to a local source folder, used in legacy mode to serve custom libraries|
|[llm](options/llm.md)|--llm||boolean|forces LLM-friendly output (compact, no color, severity-tagged)|
|[log](options/log.md)|--log||fs-entry|path to a .logz trace file produced by a previous run; activates log viewer mode|
|[logDump](options/logDump.md)|--log-dump||boolean|dump all traces to stdout instead of opening a browser (requires --log)|
|[logFilter](options/logFilter.md)|--log-filter|-lf|string|JavaScript expression (using punyexpr) to filter logs for dumping with --log-dump|
|[mavenUrl](options/mavenUrl.md)|--maven-url||url|base URL of the Maven artifact repository; required when --use-pom is set|
|[mcp](options/mcp.md)|--mcp||boolean|start a documentation-only MCP server that lets an MCP client answer questions about ui5-test-runner|
|[noBanner](options/noBanner.md)|--no-banner||boolean|do not display the startup banner (logo) and environment information|
|[noNpmInstall](options/noNpmInstall.md)|--no-npm-install||boolean|prevent any NPM install|
|[npmAllowInstallScripts](options/npmAllowInstallScripts.md)|--npm-allow-install-scripts||boolean|allow postinstall scripts when installing missing packages|
|[npmInstall](options/npmInstall.md)|--npm-install||string|npm install strategy for missing packages|
|[npmInstallMinReleaseAge](options/npmInstallMinReleaseAge.md)|--npm-install-min-release-age||integer|minimum release age (in days) required before installing a package|
|[npmInstallPrefix](options/npmInstallPrefix.md)|--npm-install-prefix||fs-entry|Directory used as the npm --prefix install target when --npm-install is set to prefix|
|[outputInterval](options/outputInterval.md)|--output-interval|-oi|timeout|interval for reporting progress on non interactive output (CI/CD)|
|[pageFilter](options/pageFilter.md)|--page-filter|-pf|regexp|filter pages to execute|
|[pageParams](options/pageParams.md)|--page-params|-pp|string|add parameters to page URL|
|[pageTimeout](options/pageTimeout.md)|--page-timeout|-pt|timeout|fails a page if it takes longer than this timeout|
|[parallel](options/parallel.md)|--parallel|-p|integer|number of parallel executions|
|[port](options/port.md)|--port||integer|Port the local web server listens on; 0 allocates a free port automatically|
|[reportDir](options/reportDir.md)|--report-dir|-r|fs-entry|directory to output test reports|
|[screenshot](options/screenshot.md)|--screenshot||boolean|take a screenshot after every OPA assertion|
|[screenshotOnFailure](options/screenshotOnFailure.md)|--screenshot-on-failure||boolean|take a screenshot when a test fails|
|[screenshotTimeout](options/screenshotTimeout.md)|--screenshot-timeout||timeout|maximum time allowed to take a screenshot|
|[seleniumApiTimeout](options/seleniumApiTimeout.md)|--selenium-api-timeout||timeout|fails a page if a selenium webdriver api call does not respond within this timeout, indicating a dead session|
|[serveOnly](options/serveOnly.md)|--serve-only|-s|boolean|start the legacy web server and serve the application without running any tests|
|[splitOpa](options/splitOpa.md)|--split-opa|-so|boolean|split OPA tests by QUnit module, creating one test page per module|
|[start](options/start.md)|--start||string|command to be executed before the tests|
|[startTimeout](options/startTimeout.md)|--start-timeout||timeout|maximum waiting time for the start command to become ready|
|[startWaitMethod](options/startWaitMethod.md)|--start-wait-method||string|HTTP method used when polling the startWaitUrl|
|[startWaitUrl](options/startWaitUrl.md)|--start-wait-url||url|URL to poll after the start command is executed|
|[ui5](options/ui5.md)|--ui5||ui5-source|URL of the UI5 CDN used in legacy mode to serve the UI5 framework resources, or a version number to download and cache the SDK locally|
|[ui5CdnUrl](options/ui5CdnUrl.md)|--ui5-cdn-url||string|URL template for downloading the SAP UI5 SDK; {version} is replaced by the version given to --ui5|
|[url](options/url.md)|--url|-u|url|URL of the page to test|
|[usePom](options/usePom.md)|--use-pom||boolean|before starting the server, read pom.xml relative to --cwd, download Maven dependency sources, and inject them as --lib entries|
|[version](options/version.md)|--version||boolean|display version|
|[watch](options/watch.md)|--watch||boolean|watch for file changes and automatically reload|
