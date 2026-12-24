import { act } from 'react';
import Backbone from 'backbone';

import CourseModel from 'models/course-model';
import { resetMonitoringForTests } from 'components/react/monitoring';
import startReactPage from 'course-list/react/index';
import { formatSummaryNumber } from 'course-list/react/platform/format';

const fixture = require('course-list/react/spec/fixtures/course-list-rows.json');
// The text of every summary card, as the server sends it.
const TEXT = require('course-list/react/spec/fixtures/summary-text.json');

describe('startReactPage', () => {
  let originalRum;
  let rum;
  let root;
  let trackingModel;

  // The page model as the server builds it: the course rows, the programs and the text of the summary cards.
  const modelWith = attributes => new CourseModel({ summary_text: TEXT, ...attributes });
  const start = (courseModel) => {
    act(() => {
      startReactPage({ courseModel, trackingModel });
    });
  };
  // Only Paragon's tooltips: other specs can leave legacy Bootstrap 3 tooltips (.tooltip) in the body.
  const tooltips = () => document.querySelectorAll('.tooltip[class*="bs-tooltip-"]');

  beforeEach(() => {
    resetMonitoringForTests();
    originalRum = window.DD_RUM;
    rum = {
      addError: jasmine.createSpy('addError'),
      addAction: jasmine.createSpy('addAction'),
    };
    window.DD_RUM = rum;
    // React and the monitoring adapter log caught errors to the console in development builds.
    spyOn(console, 'error');
    trackingModel = new Backbone.Model();
    setFixtures('<div id="course-list-react-root"><div class="loading-container">Loading</div></div>');
    root = document.getElementById('course-list-react-root');
  });

  afterEach(() => {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    window.DD_RUM = originalRum;
    Array.prototype.forEach.call(tooltips(), (tooltip) => {
      tooltip.parentNode.removeChild(tooltip);
    });
  });

  it('draws the page inside the Paragon scope, in place of the spinner', () => {
    start(modelWith({ course_list_json: fixture.rows, programs_json: fixture.programs }));

    expect(root.querySelector('.loading-container')).toBeNull();
    expect(root.querySelector('.paragon-styles')).not.toBeNull();
    expect(Array.prototype.map.call(root.querySelectorAll('h2'), node => node.textContent))
      .toEqual(['Performance summary', 'Courses']);
    expect(root.getAttribute('data-react-rendered')).toBe('course-list');
    expect(rum.addError).not.toHaveBeenCalled();
  });

  it('shows the summary cards with the server\'s totals of the course rows and the text from the page data', () => {
    start(modelWith({ course_list_json: fixture.rows }));

    const texts = selector => Array.prototype.map.call(root.querySelectorAll(selector), node => node.textContent);
    // expected_summary is what the server's CourseSummariesPresenter computes for the same rows (checked by the
    // Python presenter test), shown as the card formats it. The rows have no engagement or paid counts, so those
    // cards are left out rather than showing "--".
    const summary = fixture.expected_summary;
    const shown = value => formatSummaryNumber(value).display;
    expect(texts('.insights-summary-label')).toEqual([
      'Current Enrollment', "Master's Enrollment",
    ]);
    expect(texts('.insights-summary-number')).toEqual([
      shown(summary.current_enrollment), shown(summary.masters_enrollment),
    ]);
    expect(rum.addError).not.toHaveBeenCalled();
  });

  it('returns the store, filled from the page model', () => {
    let store;
    act(() => {
      store = startReactPage({ courseModel: modelWith({ course_list_json: fixture.rows }) });
    });

    expect(store.getState().courses.status).toBe('ready');
    expect(store.getState().courses.rows.length).toBe(4);
    expect(store.getState().summary.text).toEqual(TEXT);
  });

  it('updates the page and the card when the page model changes', () => {
    const courseModel = modelWith({});
    start(courseModel);
    expect(root.querySelector('.insights-empty-state-message')).not.toBeNull();
    expect(root.querySelector('.insights-summary-number').textContent).toBe('0');

    act(() => {
      courseModel.set('course_list_json', fixture.rows);
    });

    expect(root.querySelector('.insights-empty-state-message')).toBeNull();
    expect(root.querySelectorAll('.insights-course-table tbody tr').length).toBe(4);
    expect(root.querySelector('.insights-summary-number').textContent).toBe('240');
  });

  [
    ['no course list', {}],
    ['an empty course list', { course_list_json: [] }],
  ].forEach(([description, attributes]) => {
    it(`shows the "no course data" message for ${description}`, () => {
      start(modelWith(attributes));

      expect(root.querySelector('.insights-empty-state-message').textContent)
        .toBe('No course data is currently available for your course.');
    });
  });

  it('sends the tooltip analytics event once, when the help tooltip is shown', () => {
    const events = [];
    trackingModel.on('segment:track', (...args) => events.push(args));
    start(modelWith({ course_list_json: fixture.rows }));
    const show = () => {
      const event = document.createEvent('Event');
      event.initEvent('mouseover', true, true);
      act(() => {
        root.querySelector('button').dispatchEvent(event);
      });
    };

    show();
    show();

    expect(events).toEqual([
      ['edx.bi.tooltip.displayed', { title: TEXT.current_enrollment.label, category: 'summary', type: 'tooltip' }],
    ]);
  });

  it('puts Download CSV in the results toolbar and sends the legacy course link event', () => {
    const events = [];
    trackingModel.on('segment:track', (...args) => events.push(args));
    start(modelWith({ course_list_json: fixture.rows, course_list_download_url: '/courses/csv/course_list/' }));

    // The link asks the server for the file with what the table shows (platform/csv-url.js).
    expect(root.querySelector('.insights-results-actions a').getAttribute('href'))
      .toMatch(/^\/courses\/csv\/course_list\/\?filtered=true&/);
    const link = root.querySelector('.insights-course-link');
    act(() => {
      link.addEventListener('click', event => event.preventDefault());
      link.click();
    });
    expect(events.map(args => args[0])).toEqual(['edx.bi.ui.menu.navigated']);
  });

  it('throws when the page has no mount point', () => {
    setFixtures('<div id="somewhere-else"></div>');

    expect(() => startReactPage({ courseModel: modelWith({}) })).toThrowError(/course-list-react-root/);
  });

  it('sends the page view of the course list when it starts', () => {
    const pageViews = jasmine.createSpy('pageViews');
    trackingModel.on('segment:page', pageViews);
    start(modelWith({ course_list_json: fixture.rows }));

    expect(trackingModel.get('page').name).toBe('insights_home');
    expect(pageViews).toHaveBeenCalledTimes(1);
  });

  describe('the Timeframe', () => {
    const ROWS_URL = '/courses/json/course_list/';
    const titles = () => Array.prototype.map.call(root.querySelectorAll('.insights-course-title'), node => node.textContent);
    let server;

    beforeEach(() => {
      server = sinon.fakeServer.create();
    });

    afterEach(() => {
      server.restore();
    });

    it('is shown with the filters when the server gives the rows of a range, and shows the rows of the address\'s', () => {
      const rangeRow = fixture.rows[0];
      server.respondWith('GET', `${ROWS_URL}?timeframe=30d`, [
        200, { 'Content-Type': 'application/json' }, JSON.stringify({ course_list_json: [rangeRow] }),
      ]);
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#?timeframe=30d`);
      start(modelWith({
        course_list_json: fixture.rows,
        programs_json: fixture.programs,
        enable_course_filters: true,
        course_list_rows_url: ROWS_URL,
      }));

      expect(root.querySelector('#timeframe-toggle')).not.toBeNull();
      expect(server.requests.length).toBe(1);

      act(() => server.respond());

      expect(titles()).toEqual([rangeRow.catalog_course_title]);
    });

    it('shows the page\'s own rows again, without a request, back on All Time', () => {
      server.respondWith('GET', `${ROWS_URL}?timeframe=30d`, [
        200, { 'Content-Type': 'application/json' }, JSON.stringify({ course_list_json: [fixture.rows[0]] }),
      ]);
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#?timeframe=30d`);
      start(modelWith({
        course_list_json: fixture.rows,
        programs_json: fixture.programs,
        enable_course_filters: true,
        course_list_rows_url: ROWS_URL,
      }));
      act(() => server.respond());
      expect(titles().length).toBe(1);

      act(() => root.querySelector('#timeframe-toggle').click());
      act(() => root.querySelectorAll('.insights-timeframe-menu input[type="radio"]')[0].click());

      expect(server.requests.length).toBe(1);
      expect(titles().length).toBe(fixture.rows.length);
    });

    it('is not shown, and nothing is fetched, without the server\'s URL for the rows of a range', () => {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#?timeframe=30d`);
      start(modelWith({ course_list_json: fixture.rows, enable_course_filters: true }));

      expect(root.querySelector('#timeframe-toggle')).toBeNull();
      expect(server.requests.length).toBe(0);
      expect(titles().length).toBe(fixture.rows.length);
    });
  });

  describe('Sales Model and Funding Model', () => {
    const SEGMENT_HASH = '#?sales=b2b&funding=alacarte';
    const texts = selector => Array.prototype.map.call(root.querySelectorAll(selector), node => node.textContent);
    const toggleLabels = () => texts('.dropdown-toggle');
    const headers = () => texts('thead th');
    const courseTitles = () => texts('.insights-course-title');
    const csvLink = () => root.querySelector('.insights-results-actions a').getAttribute('href');
    const startAt = (hash, rows) => {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${hash}`);
      start(modelWith({
        course_list_json: rows, enable_course_filters: true, course_list_download_url: '/courses/csv/course_list/',
      }));
    };
    // The fixture's rows with the counts the API sends from Snowflake.
    const COUNTS = [
      {
        b2b_count: 10, b2c_count: 0, subscription_count: 0, alacarte_count: 10, total_engagements: 80,
      },
      {
        b2b_count: 0, b2c_count: 5, subscription_count: 5, alacarte_count: 0, total_engagements: 20,
      },
      {
        b2b_count: 0, b2c_count: 0, subscription_count: 0, alacarte_count: 0, total_engagements: 0,
      },
      {
        b2b_count: 3, b2c_count: 4, subscription_count: 7, alacarte_count: 0, total_engagements: 5,
      },
    ];
    const rowsWithCounts = () => fixture.rows.map((row, index) => ({ ...row, ...COUNTS[index] }));

    it('are not offered without their data, and the address\'s values of them are ignored', () => {
      startAt(SEGMENT_HASH, fixture.rows);

      expect(toggleLabels().join('|')).not.toMatch(/Sales Model|Funding Model/);
      expect(headers().join('|')).not.toMatch(/Sales Model|Funding Model|B2B Enrollment|Subscription Enrollment/);
      expect(texts('.insights-summary-label')).not.toContain('Total Engagements');
      expect(root.querySelector('.insights-applied-filters')).toBeNull();
      expect(courseTitles().length).toBe(4);
      expect(root.textContent).toContain('Course runs: 4');
      expect(csvLink()).not.toMatch(/sales=|funding=/);
    });

    it('filter the table, the cards, the count and the file once the rows have their data', () => {
      startAt(SEGMENT_HASH, rowsWithCounts());

      expect(toggleLabels().join('|')).toMatch(/Sales Model.*Funding Model/);
      expect(headers().join('|')).toMatch(/B2B Enrollment.*Subscription Enrollment/);
      expect(texts('.insights-applied-filters .insights-applied-filter'))
        .toEqual(['Sales Model: B2B', 'Funding Model: À la carte']);
      // Only Algebra I has B2B and à la carte learners.
      expect(courseTitles()).toEqual(['Algebra I']);
      expect(root.textContent).toContain('Course runs: 1');
      const engagements = texts('.insights-summary-label').indexOf('Total Engagements');
      expect(engagements).not.toBe(-1);
      expect(texts('.insights-summary-number')[engagements]).toBe('80');
      // Subscription Enrollment (0) + À la Carte Enrollment (10), in the table and in the card.
      expect(texts('tbody tr > *')[headers().findIndex(text => text.indexOf('Total Paid Enrollment') === 0)]).toBe('10');
      expect(texts('.insights-summary-number')[texts('.insights-summary-label').indexOf('Total Paid Enrollment')])
        .toBe('10');
      expect(csvLink()).toContain('sales=b2b');
      expect(csvLink()).toContain('funding=alacarte');
    });

    describe('an old link to columns that were removed or replaced', () => {
      const OLD_LINK = '#?cols=cumulative_count,verified_enrollment&sortKey=count&order=desc';

      it('shows the default columns, in the table and the file, when the API sends no paid counts', () => {
        startAt(OLD_LINK, fixture.rows);

        expect(headers().length).toBeGreaterThan(1);
        expect(headers().join('|')).toMatch(/Start Date.*Current Enrollment/);
        expect(headers().join('|')).not.toContain('Total Paid Enrollment');
        expect(root.querySelector('thead th[aria-sort="descending"]').textContent).toContain('Current Enrollment');
        expect(decodeURIComponent(csvLink())).toMatch(/cols=start_date,.*count/);
      });

      it('shows Total Paid Enrollment when the API sends the counts', () => {
        startAt(OLD_LINK, rowsWithCounts());

        expect(headers().length).toBe(2);
        expect(headers()[1]).toContain('Total Paid Enrollment');
      });

      it('still shows only Course Name when no column is ticked', () => {
        startAt('#?cols=', fixture.rows);

        expect(headers().length).toBe(1);
      });
    });
  });

  it('shows the view in the address of the page, and keeps the address up to date', () => {
    jasmine.clock().install();
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#?text_search=bio&sortKey=count&order=desc`);
    start(modelWith({ course_list_json: fixture.rows }));

    expect(root.querySelector('input[type="search"]').value).toBe('bio');
    expect(Array.prototype.map.call(root.querySelectorAll('.insights-course-title'), node => node.textContent))
      .toEqual(['Biology']);
    expect(root.querySelector('thead th[aria-sort="descending"]').textContent).toContain('Current Enrollment');

    const header = Array.prototype.find.call(
      root.querySelectorAll('thead th button'),
      node => node.textContent.indexOf('Start Date') === 0,
    );
    act(() => header.click());
    // The address is rewritten once the view has stopped changing for a moment.
    jasmine.clock().tick(250);
    expect(window.location.hash).toBe('#?text_search=bio&sortKey=start_date&order=asc&page=1');
    jasmine.clock().uninstall();
  });
});
