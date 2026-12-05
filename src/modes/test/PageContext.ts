import type { IWindow } from '../../browsers/IBrowser.js';
import type { PageProgressData } from '../../platform/logger/types.js';
import type { IError } from '../../types/IError.js';

export type PageContext = {
  pageId: number;
  urls: string[];
  url: string;
  page: IWindow;
  loopDelay: number;
  type: PageProgressData['type'];
  lastExecuted: number;
  errors: number;
  lastTotal: number;
  isSuite: boolean;
  hasFailed: boolean;
  failureMessage?: string;
  failureError?: IError;
  lastUncaughtErrorsCount: number;
};
