/*
 * This file is generated from the option documentation in docs/options/*.md.
 * Do NOT edit it by hand — run `make options` to regenerate it.
 */
import { punyexpr } from 'punyexpr';
import type { Configuration } from './Configuration.js';

export const derivations: Array<(configuration: Configuration) => void> = [
  (configuration) => {
    if (punyexpr('llm')(configuration)) {
      Object.assign(configuration, {
        ci: punyexpr('true')(configuration) as unknown,
        noBanner: punyexpr('true')(configuration) as unknown
      });
    }
  },
  (configuration) => {
    if (punyexpr('(start !== undefined) && (startWaitUrl === undefined) && (url !== undefined)')(configuration)) {
      Object.assign(configuration, { startWaitUrl: punyexpr('url[0]')(configuration) as unknown });
    }
  }
];
