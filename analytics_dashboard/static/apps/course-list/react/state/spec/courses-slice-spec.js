import reducer, {
  acceptValidRows, coursesFailed, coursesLoaded, coursesLoading, coursesRetried, coursesUnavailable, initialState,
  selectStatus,
} from 'course-list/react/state/courses-slice';

describe('courses slice', () => {
  it('starts with no rows, no programs and the loading status', () => {
    expect(reducer(undefined, { type: 'unknown' })).toEqual({ rows: [], programs: [], status: 'loading' });
    expect(initialState.status).toBe('loading');
  });

  it('stores the rows and programs and becomes ready when they are loaded', () => {
    const rows = [{ course_id: 'a' }];
    const programs = [{ program_id: 'p', course_ids: ['a'] }];

    expect(reducer(undefined, coursesLoaded({ rows, programs }))).toEqual({ rows, programs, status: 'ready' });
  });

  it('becomes unavailable, dropping the rows of before and keeping the programs', () => {
    const programs = [{ program_id: 'p', course_ids: ['a'] }];
    const state = reducer(undefined, coursesLoaded({ rows: [{ course_id: 'a' }], programs }));

    expect(reducer(state, coursesUnavailable())).toEqual({ rows: [], programs, status: 'unavailable' });
  });

  it('loads again, keeping its rows and programs until the new ones come', () => {
    const programs = [{ program_id: 'p', course_ids: ['a'] }];
    const state = reducer(undefined, coursesLoaded({ rows: [{ course_id: 'a' }], programs }));

    expect(reducer(state, coursesLoading())).toEqual({ rows: [{ course_id: 'a' }], programs, status: 'loading' });
  });

  it('becomes an error, keeping what it has', () => {
    expect(reducer(undefined, coursesFailed()).status).toBe('error');
  });

  it('loads again after an error when the user tries again, keeping what it has', () => {
    const state = reducer(reducer(undefined, coursesLoaded({ rows: [{ course_id: 'a' }], programs: [] })), coursesFailed());

    expect(reducer(state, coursesRetried())).toEqual({ rows: [{ course_id: 'a' }], programs: [], status: 'loading' });
  });

  it('ignores a retry when there is no error', () => {
    const state = reducer(undefined, coursesLoaded({ rows: [], programs: [] }));

    expect(reducer(state, coursesRetried())).toBe(state);
  });

  it('selects its status from the store state', () => {
    expect(selectStatus({ courses: reducer(undefined, coursesUnavailable()) })).toBe('unavailable');
  });

  describe('acceptValidRows', () => {
    it('keeps rows that have a non-empty string course_id', () => {
      const rows = [{ course_id: 'a' }, { course_id: 'b', extra: 1 }];

      expect(acceptValidRows(rows)).toEqual({ rows, rejectedCount: 0 });
    });

    it('rejects anything else and counts it', () => {
      const result = acceptValidRows([{ course_id: 'a' }, {}, { course_id: '' }, { course_id: 5 }, null, 'text', 7]);

      expect(result.rows).toEqual([{ course_id: 'a' }]);
      expect(result.rejectedCount).toBe(6);
    });
  });
});
