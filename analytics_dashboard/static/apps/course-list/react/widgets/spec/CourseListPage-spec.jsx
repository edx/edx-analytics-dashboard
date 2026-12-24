import $ from 'jquery';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';

import { resetMonitoringForTests } from 'components/react/monitoring';
import ParagonProvider from 'components/react/paragon/ParagonProvider';
import ignoreExpectedErrors from 'components/react/spec/ignore-expected-errors';
import connectRangeRowsToStore from 'course-list/react/platform/course-rows-for-range';
import {
  coursesFailed, coursesLoaded, coursesUnavailable,
} from 'course-list/react/state/courses-slice';
import { searchChanged, timeframeChanged } from 'course-list/react/state/query-slice';
import createCourseListStore from 'course-list/react/state/store';
import { summaryTextLoaded } from 'course-list/react/state/summary-slice';
import CourseListPage from 'course-list/react/widgets/CourseListPage';

// The text of every summary card, as the server sends it.
const TEXT = require('course-list/react/spec/fixtures/summary-text.json');

describe('CourseListPage', () => {
  let element;
  let root;
  let store;
  let restoreOnError;
  let onSectionError;

  const render = () => {
    act(() => {
      root.render(
        <Provider store={store}>
          <ParagonProvider><CourseListPage onSectionError={onSectionError} /></ParagonProvider>
        </Provider>,
      );
    });
  };
  const dispatch = (action) => {
    act(() => {
      store.dispatch(action);
    });
  };
  const placeholders = () => {
    const nodes = element.querySelectorAll('.insights-placeholder');
    return Array.prototype.map.call(nodes, node => node.textContent);
  };

  beforeEach(() => {
    restoreOnError = ignoreExpectedErrors(['Course data is not valid.', 'Summary text is not available.']);
    // React logs errors that an error boundary caught to the console in development builds.
    spyOn(console, 'error');
    onSectionError = jasmine.createSpy('onSectionError');
    setFixtures('<div id="course-list-page-root"></div>');
    element = document.getElementById('course-list-page-root');
    root = createRoot(element);
    store = createCourseListStore();
    store.dispatch(summaryTextLoaded(TEXT));
  });

  afterEach(() => {
    act(() => root.unmount());
    restoreOnError();
  });

  it('has the Performance summary and Courses sections with their headings', () => {
    dispatch(coursesLoaded({ rows: [], programs: [] }));
    render();

    const headings = Array.prototype.map.call(element.querySelectorAll('section h2'), node => node.textContent);
    expect(headings).toEqual(['Performance summary', 'Courses']);
    const sections = element.querySelectorAll('section');
    expect(sections[0].getAttribute('aria-labelledby')).toBe('performance-summary-heading');
    expect(sections[1].getAttribute('aria-labelledby')).toBe('courses-heading');
    expect(document.getElementById('courses-heading').textContent).toBe('Courses');
  });

  it('has the summary cards, the filter bar and the course table, once the data is ready', () => {
    dispatch(coursesLoaded({ rows: [], programs: [] }));
    render();

    // No row has the data of Total Engagements and Total Paid Enrollment, so their cards are left out.
    expect(element.querySelectorAll('.pgn__card').length).toBe(2);
    expect(element.querySelector('input[type="search"]')).not.toBeNull();
    expect(placeholders()).toEqual([]);
    expect(element.textContent).toContain('Course runs: 0');
    expect(onSectionError).not.toHaveBeenCalled();
  });

  it('shows the total of the course rows in the Current Enrollment card', () => {
    dispatch(coursesLoaded({ rows: [{ course_id: 'a', count: 40 }, { course_id: 'b', count: 2 }], programs: [] }));
    render();

    expect(element.querySelector('.insights-summary-number').textContent).toBe('42');
  });

  it('shows the error state only in the summary when the server sent no text for the cards', () => {
    dispatch(summaryTextLoaded({}));
    dispatch(coursesLoaded({ rows: [], programs: [] }));
    render();

    expect(element.querySelectorAll('.alert-error').length).toBe(1);
    expect(element.querySelector('.pgn__card')).toBeNull();
    expect(element.textContent).toContain('Course runs: 0');
    expect(onSectionError).toHaveBeenCalledTimes(1);
    expect(onSectionError.calls.argsFor(0)[0]).toBe('course-list-summary');
  });

  it('shows the loading state in the results while the data is loading', () => {
    render();

    expect(element.querySelector('.insights-loading-state')).not.toBeNull();
  });

  it('shows the legacy "no course data" message in the results when the data is unavailable', () => {
    dispatch(coursesUnavailable());
    render();

    expect(element.querySelector('.insights-empty-state-message').textContent)
      .toBe('No course data is currently available for your course.');
    expect(element.textContent).toContain('check back regularly for up-to-date metrics.');
  });

  it('shows the error state in the sections that need the course data when it is malformed, and keeps the rest', () => {
    dispatch(coursesFailed());
    render();

    expect(element.querySelectorAll('.alert-error').length).toBe(2);
    expect(element.querySelector('.alert-error .alert-title').textContent).toBe('We are unable to load this section.');
    expect(element.querySelectorAll('h2').length).toBe(2);
    expect(element.querySelector('.pgn__card')).toBeNull();
    expect(placeholders().length).toBe(0);
    expect(onSectionError.calls.allArgs().map(args => args[0]))
      .toEqual(['course-list-summary', 'course-list-results']);
  });

  it('works without onSectionError', () => {
    dispatch(coursesFailed());
    act(() => {
      root.render(<Provider store={store}><ParagonProvider><CourseListPage /></ParagonProvider></Provider>);
    });

    expect(element.querySelectorAll('.alert-error').length).toBe(2);
  });

  it('has no Try again button when the page\'s own data is malformed', () => {
    dispatch(coursesFailed());
    render();

    expect(element.querySelector('.insights-error-retry')).toBeNull();
    expect(element.querySelector('.alert-copy-with-title').textContent).toBe('Reload the page to try again.');
  });

  describe('when the rows of a Timeframe range fail to load', () => {
    const ALL_TIME_ROWS = [{ course_id: 'all-time', catalog_course_title: 'All time', count: 5 }];
    const RANGE_ROWS = [{ course_id: 'range', catalog_course_title: 'Range', count: 3 }];
    let requests;

    const choose = range => dispatch(timeframeChanged({ range }));
    const answer = (index, rows) => act(() => { requests[index].deferred.resolve({ course_list_json: rows }); });
    const fail = index => act(() => { requests[index].deferred.reject({ status: 503 }); });
    const errors = () => element.querySelectorAll('.alert-error');
    const currentEnrollment = () => element.querySelector('.insights-summary-number').textContent;

    beforeEach(() => {
      resetMonitoringForTests();
      requests = [];
      const ajax = jasmine.createSpy('ajax').and.callFake(() => {
        const deferred = $.Deferred();
        requests.push({ deferred });
        return deferred.promise();
      });
      const showPageRows = () => store.dispatch(coursesLoaded({ rows: ALL_TIME_ROWS, programs: [] }));
      showPageRows();
      connectRangeRowsToStore(store, { rowsUrl: '/courses/json/course_list/', showPageRows, ajax });
      render();
      choose('7d');
      fail(0);
    });

    it('shows the error state with Try again in the summary and the results, and keeps the filter bar working', () => {
      expect(errors().length).toBe(2);
      expect(element.querySelectorAll('.insights-error-retry').length).toBe(2);

      const search = element.querySelector('input[type="search"]');
      expect(search).not.toBeNull();
      dispatch(searchChanged('range'));
      expect(store.getState().query.search).toBe('range');
      expect(element.querySelector('input[type="search"]').value).toBe('range');
    });

    it('loads the courses and the summary cards again on All Time', () => {
      choose('all');

      expect(errors().length).toBe(0);
      expect(currentEnrollment()).toBe('5');
      expect(element.textContent).toContain('Course runs: 1');
    });

    it('loads another range', () => {
      choose('30d');

      expect(errors().length).toBe(0);
      expect(element.querySelector('.insights-loading-state')).not.toBeNull();

      answer(1, RANGE_ROWS);

      expect(errors().length).toBe(0);
      expect(currentEnrollment()).toBe('3');
      expect(element.textContent).toContain('Course runs: 1');
    });

    it('asks again for the failed range when Try again is clicked, and shows its data', () => {
      act(() => element.querySelector('.insights-error-retry').click());

      expect(requests.length).toBe(2);
      expect(errors().length).toBe(0);

      answer(1, RANGE_ROWS);

      expect(currentEnrollment()).toBe('3');
    });

    it('moves focus to the heading of the section whose Try again was clicked, as the button goes away', () => {
      const buttons = element.querySelectorAll('.insights-error-retry');
      act(() => buttons[1].click());

      expect(document.activeElement).toBe(document.getElementById('courses-heading'));
      expect(element.querySelector('.insights-error-retry')).toBeNull();
    });

    it('moves focus to the Performance summary heading after its own Try again', () => {
      act(() => element.querySelector('.insights-error-retry').click());

      expect(document.activeElement).toBe(document.getElementById('performance-summary-heading'));
    });

    it('shows the error state again when the retry fails too', () => {
      act(() => element.querySelector('.insights-error-retry').click());
      fail(1);

      expect(errors().length).toBe(2);
    });
  });
});
