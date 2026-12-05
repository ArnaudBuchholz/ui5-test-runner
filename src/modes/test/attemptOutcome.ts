import type { CommonTestReport } from '../../types/CommonTestReportFormat.js';
import type { IError } from '../../types/IError.js';
import type { PageProgressData } from '../../platform/logger/types.js';

type TestResults = CommonTestReport['results'];

export type MergeMetadata = { pageId: number; type: PageProgressData['type'] };

export type AttemptOutcome =
  | { status: 'passed'; results: TestResults; merge: MergeMetadata }
  | {
      status: 'failed';
      message: string;
      crashed: boolean;
      results?: TestResults;
      merge?: MergeMetadata;
      reportMessage?: string;
      error?: IError;
    }
  | { status: 'suite' };
