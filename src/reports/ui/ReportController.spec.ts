import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import type { Mock } from 'vitest';
import { ReportController } from './ReportController.js';
import { BREADCRUMBS } from './types.js';
import type { State } from './types.js';
import type { CommonTestReport } from '../../types/CommonTestReportFormat.js';
import { createEmptyTestResults, createTestResults, SPEC_VERSION } from '../../types/CommonTestReportFormat.js';
import { TestReportBuilder } from '../../utils/shared/TestReportBuilder.js';
import { SUITE_SEPARATOR } from './suites.js';

const REPORT_ID = 'report-id' as const;
const REPORT_GENERATED_BY = 'test' as const;

it('has an empty initial state', () => {
  const controller = new ReportController();
  expect(controller.state).toStrictEqual<State>({
    report: {
      reportFormat: 'CTRF',
      specVersion: SPEC_VERSION,
      results: createEmptyTestResults()
    },
    filterOnSuiteUid: '',
    filterOnStatus: '',
    search: '',
    sortBy: '',
    sortAscending: true,
    mode: 'open',
    suites: [],
    tests: []
  });
});

it('shows the report when set', () => {
  const reportBuilder = new TestReportBuilder(REPORT_ID, REPORT_GENERATED_BY);
  reportBuilder.merge(
    'http://localhost',
    createTestResults({
      tests: [
        {
          suite: ['test'],
          name: 'test',
          status: 'passed'
        }
      ]
    })
  );
  reportBuilder.finalize();
  const { report } = reportBuilder;
  const controller = new ReportController();
  const update = vi.fn();
  controller.connect(update);
  controller.interaction({
    report
  });
  expect(update).toHaveBeenCalledWith({
    mode: 'display',
    suites: [
      {
        uid: 'http://localhost',
        label: 'http://localhost',
        suites: [
          {
            uid: `http://localhost${SUITE_SEPARATOR}test`,
            label: 'test',
            suites: []
          }
        ]
      }
    ],
    tests: [
      {
        suite: ['http://localhost', 'test'],
        [BREADCRUMBS]: [
          {
            uid: 'http://localhost',
            label: 'http://localhost',
            suites: [
              {
                uid: `http://localhost${SUITE_SEPARATOR}test`,
                label: 'test',
                suites: []
              }
            ]
          },
          {
            uid: `http://localhost${SUITE_SEPARATOR}test`,
            label: 'test',
            suites: []
          }
        ],
        name: 'test',
        status: 'passed',
        duration: 0
      }
    ]
  });
});

it('exports the report by downloading it', () => {
  const controller = new ReportController();
  const mock = {
    setAttribute: vi.fn(),
    click: vi.fn()
  };
  const spy = vi.spyOn(document, 'createElement').mockReturnValue(mock as unknown as HTMLElement);
  const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:report');
  controller.interaction({ action: 'export' });
  expect(spy).toHaveBeenCalledOnce();
  expect(spy).toHaveBeenCalledWith('a');
  expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob) as Blob);
  expect(mock.setAttribute).toHaveBeenCalledWith('href', 'blob:report');
  expect(mock.setAttribute).toHaveBeenCalledWith('download', 'report.json');
  expect(mock.click).toHaveBeenCalledOnce();
});

describe('filtering and sorting', () => {
  const SUITE_URL = 'http://localhost/suite.html';
  const QUNIT_URL = 'http://localhost/qunit.html';
  const OPA_URL = 'http://localhost/opa.html';

  let report: CommonTestReport;

  beforeAll(() => {
    const reportBuilder = new TestReportBuilder(REPORT_ID, REPORT_GENERATED_BY);
    reportBuilder.addSuite(SUITE_URL, [QUNIT_URL, OPA_URL]);
    reportBuilder.merge(
      'http://localhost/qunit.html',
      createTestResults({
        tests: [
          { suite: ['qunit 1'], name: 'qunit 1.1', status: 'passed', duration: 60 },
          { suite: ['qunit 1'], name: 'qunit 1.2', status: 'passed', duration: 5 },
          { suite: ['qunit 1'], name: 'qunit 1.3', status: 'failed', duration: 40 },
          { suite: ['qunit 1'], name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { suite: ['qunit 2'], name: 'qunit 2.1', status: 'passed', duration: 20 },
          { suite: ['qunit 2'], name: 'qunit 2.2', status: 'passed', duration: 1 }
        ]
      })
    );
    reportBuilder.merge(
      'http://localhost/opa.html',
      createTestResults({
        tests: [
          { suite: ['opa 1'], name: 'opa 1.1', status: 'passed', duration: 120 },
          { suite: ['opa 1'], name: 'opa 1.2', status: 'passed', duration: 11 },
          { suite: ['opa 1'], name: 'opa 1.3', status: 'failed', duration: 100 },
          { suite: ['opa 1'], name: 'opa 1.4', status: 'skipped', duration: 9 },
          { suite: ['opa 2'], name: 'opa 2.1', status: 'passed', duration: 80 },
          { suite: ['opa 2'], name: 'opa 2.2', status: 'passed', duration: 7 }
        ]
      })
    );
    reportBuilder.finalize();
    report = reportBuilder.report;
  });

  let controller: ReportController;
  let update: Mock;

  beforeEach(() => {
    controller = new ReportController();
    update = vi.fn();
    controller.connect(update);
    controller.interaction({
      report
    });
  });

  it('shows all tests by default', () => {
    expect(controller.state).toMatchObject({
      filterOnSuiteUid: '',
      filterOnStatus: '',
      search: '',
      sortBy: '',
      tests: report.results.tests
    });
  });

  const addSuites = (tests: object[]): object[] =>
    tests.map((object) => ({
      suite: expect.any(Array) as string[],
      ...object
    }));

  describe('filterOnSuiteUid', () => {
    it('shows all tests from suite', () => {
      controller.interaction({ filterOnSuiteUid: SUITE_URL });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'opa 1.1', status: 'passed', duration: 120 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 2.2', status: 'passed', duration: 7 }
        ])
      );
    });

    it('shows only qunit tests', () => {
      controller.interaction({ filterOnSuiteUid: `${SUITE_URL}${SUITE_SEPARATOR}${QUNIT_URL}` });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 }
        ])
      );
    });

    it('shows only qunit tests from qunit 2', () => {
      controller.interaction({
        filterOnSuiteUid: `${SUITE_URL}${SUITE_SEPARATOR}${QUNIT_URL}${SUITE_SEPARATOR}qunit 2`
      });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 }
        ])
      );
    });
  });

  describe('filterOnStatus', () => {
    it('shows all passed tests', () => {
      controller.interaction({ filterOnStatus: 'passed' });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'opa 1.1', status: 'passed', duration: 120 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 2.2', status: 'passed', duration: 7 }
        ])
      );
    });

    it('shows all failed tests', () => {
      controller.interaction({ filterOnStatus: 'failed' });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'opa 1.3', status: 'failed', duration: 100 }
        ])
      );
    });

    it('shows all other tests', () => {
      controller.interaction({ filterOnStatus: 'other' });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 }
        ])
      );
    });

    it('shows no tests when filtering flaky on a report without flaky tests', () => {
      controller.interaction({ filterOnStatus: 'flaky' });
      expect(controller.state.tests).toStrictEqual([]);
    });
  });

  describe('filterOnStatus flaky', () => {
    let flakyController: ReportController;

    beforeEach(() => {
      const reportBuilder = new TestReportBuilder(REPORT_ID, REPORT_GENERATED_BY);
      reportBuilder.merge(
        'http://localhost/flaky.html',
        createTestResults({
          tests: [
            { name: 'stable', status: 'passed', duration: 1 },
            { name: 'recovered', status: 'passed', duration: 2, flaky: true, retries: 1 }
          ]
        })
      );
      reportBuilder.finalize();
      flakyController = new ReportController();
      flakyController.connect(vi.fn());
      flakyController.interaction({ report: reportBuilder.report });
    });

    it('shows only flaky tests when filtering on flaky', () => {
      flakyController.interaction({ filterOnStatus: 'flaky' });
      expect(flakyController.state.tests).toMatchObject([{ name: 'recovered', flaky: true, retries: 1 }]);
    });
  });

  describe('search', () => {
    it('filters test by name', () => {
      controller.interaction({ search: '.2' });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 2.2', status: 'passed', duration: 7 }
        ])
      );
    });
  });

  describe('filterOnSuiteUi + filterOnStatus + search', () => {
    it('shows only qunit tests', () => {
      controller.interaction({
        filterOnSuiteUid: `${SUITE_URL}${SUITE_SEPARATOR}${QUNIT_URL}`,
        filterOnStatus: 'passed',
        search: '.2'
      });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 }
        ])
      );
    });
  });

  describe('sorting', () => {
    it('returns all records by default (sortAscending)', () => {
      controller.interaction({ sortBy: '', sortAscending: true });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'opa 1.1', status: 'passed', duration: 120 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 2.2', status: 'passed', duration: 7 }
        ])
      );
    });

    it('returns all records by default (!sortAscending)', () => {
      controller.interaction({ sortBy: '', sortAscending: false });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'opa 1.1', status: 'passed', duration: 120 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 2.2', status: 'passed', duration: 7 }
        ])
      );
    });

    it('sorts by name (sortAscending)', () => {
      controller.interaction({ sortBy: 'name', sortAscending: true });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'opa 1.1', status: 'passed', duration: 120 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 2.2', status: 'passed', duration: 7 },
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 }
        ])
      );
    });

    it('sorts by name (!sortAscending)', () => {
      controller.interaction({ sortBy: 'name', sortAscending: false });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'opa 2.2', status: 'passed', duration: 7 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 1.1', status: 'passed', duration: 120 }
        ])
      );
    });

    it('sorts by duration (sortAscending)', () => {
      controller.interaction({ sortBy: 'duration', sortAscending: true });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'qunit 2.2', status: 'passed', duration: 1 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'opa 2.2', status: 'passed', duration: 7 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 1.1', status: 'passed', duration: 120 }
        ])
      );
    });

    it('sorts by duration (!sortAscending)', () => {
      controller.interaction({ sortBy: 'duration', sortAscending: false });
      expect(controller.state.tests).toMatchObject(
        addSuites([
          { name: 'opa 1.1', status: 'passed', duration: 120 },
          { name: 'opa 1.3', status: 'failed', duration: 100 },
          { name: 'opa 2.1', status: 'passed', duration: 80 },
          { name: 'qunit 1.1', status: 'passed', duration: 60 },
          { name: 'qunit 1.3', status: 'failed', duration: 40 },
          { name: 'qunit 2.1', status: 'passed', duration: 20 },
          { name: 'opa 1.2', status: 'passed', duration: 11 },
          { name: 'opa 1.4', status: 'skipped', duration: 9 },
          { name: 'opa 2.2', status: 'passed', duration: 7 },
          { name: 'qunit 1.2', status: 'passed', duration: 5 },
          { name: 'qunit 1.4', status: 'skipped', duration: 3 },
          { name: 'qunit 2.2', status: 'passed', duration: 1 }
        ])
      );
    });
  });
});
