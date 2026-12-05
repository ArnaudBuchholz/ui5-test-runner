/*
 * This file is generated from the option documentation in docs/options/*.md.
 * Do NOT edit it by hand — run `make options` to regenerate it.
 */
export type Configuration = {
  agentDetectionInterval: number;
  agentDetectionMaxInterval: number;
  agentDetectionTimeout: number;
  agentNoTestsTimeout: number;
  agentScreenshotTimeout: number;
  coverageNever: string[];
  coverageOnly: string[];
  coverageRemoteInstrument: string[];
  driver: string;
  isolation: string;
  parallel: number;
  screenshot: boolean;
  splitOpa: boolean;
  pageId: number;
};
