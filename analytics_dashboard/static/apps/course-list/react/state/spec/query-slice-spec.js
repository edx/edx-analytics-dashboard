import reducer, {
  filterChanged, filtersCleared, pageChanged, queryRestored, searchChanged, sortChanged, timeframeChanged,
} from 'course-list/react/state/query-slice';

describe('query slice', () => {
  const empty = {
    search: '',
    filters: {},
    sort: { key: 'catalog_course_title', dir: 'asc' },
    page: 1,
    timeframe: { range: 'all', from: '', to: '' },
  };

  it('starts with no search and no filters, sorted by course name, on the first page, for all time', () => {
    expect(reducer(undefined, { type: 'init' })).toEqual(empty);
  });

  it('stores the timeframe, filling what it leaves out, and starts again at the first page when its rows change', () => {
    const onPage3 = { ...empty, page: 3 };

    expect(reducer(onPage3, timeframeChanged({ range: '30d' })))
      .toEqual({ ...onPage3, page: 1, timeframe: { range: '30d', from: '', to: '' } });
    expect(reducer(onPage3, timeframeChanged({ range: 'custom', from: '2026-01-01', to: '2026-02-01' })).page).toBe(1);

    const on30dPage3 = { ...onPage3, timeframe: { range: '30d', from: '', to: '' } };
    expect(reducer(on30dPage3, timeframeChanged({ range: '7d' })).page).toBe(1);
    expect(reducer(on30dPage3, timeframeChanged({ range: 'all' })).page).toBe(1);
  });

  it('keeps the page when the timeframe still shows the same rows (Custom without both dates is All Time)', () => {
    const onPage3 = { ...empty, page: 3 };

    const custom = reducer(onPage3, timeframeChanged({ range: 'custom' }));
    expect(custom).toEqual({ ...onPage3, timeframe: { range: 'custom', from: '', to: '' } });
    const oneDate = reducer(custom, timeframeChanged({ range: 'custom', from: '2026-01-01' }));
    expect(oneDate).toEqual({ ...onPage3, timeframe: { range: 'custom', from: '2026-01-01', to: '' } });
    expect(reducer(oneDate, timeframeChanged({ range: 'all' })).page).toBe(3);
  });

  it('stores the search text', () => {
    expect(reducer(empty, searchChanged('algebra')).search).toBe('algebra');
  });

  it('stores the selected values of a filter, and drops a filter with nothing selected', () => {
    const selected = reducer(empty, filterChanged({ id: 'availability', values: ['Current'] }));
    expect(selected.filters).toEqual({ availability: ['Current'] });

    expect(reducer(selected, filterChanged({ id: 'availability', values: [] })).filters).toEqual({});
  });

  it('sets the sort, and starts again at the first page', () => {
    const state = reducer({ ...empty, page: 3 }, sortChanged({ key: 'count', dir: 'desc' }));

    expect(state.sort).toEqual({ key: 'count', dir: 'desc' });
    expect(state.page).toBe(1);
    expect(reducer(empty, sortChanged({ key: 'count', dir: 'sideways' })).sort.dir).toBe('asc');
  });

  it('sets the page, and ignores a page that is not a whole number from 1', () => {
    expect(reducer(empty, pageChanged(2)).page).toBe(2);
    expect(reducer(empty, pageChanged(0)).page).toBe(1);
    expect(reducer(empty, pageChanged(1.5)).page).toBe(1);
  });

  it('starts again at the first page after a new search or filter', () => {
    const onPage3 = { ...empty, page: 3 };

    expect(reducer(onPage3, searchChanged('algebra')).page).toBe(1);
    expect(reducer(onPage3, filterChanged({ id: 'availability', values: ['Current'] })).page).toBe(1);
  });

  it('clears every filter and the timeframe, keeps the search and the sort, and starts again at the first page', () => {
    const filtered = {
      search: 'bio',
      filters: { availability: ['Current'], program_ids: ['program-a'] },
      sort: { key: 'count', dir: 'desc' },
      page: 4,
      timeframe: { range: 'custom', from: '2026-01-01', to: '2026-02-01' },
    };

    expect(reducer(filtered, filtersCleared())).toEqual({
      ...empty, search: 'bio', sort: { key: 'count', dir: 'desc' },
    });
  });

  it('restores the query from the address: what it has, and the start for what it hasn\'t', () => {
    const current = {
      search: 'old', filters: { availability: ['Current'] }, sort: { key: 'count', dir: 'desc' }, page: 5,
    };

    expect(reducer(current, queryRestored({ search: 'new', page: 2 }))).toEqual({ ...empty, search: 'new', page: 2 });
    expect(reducer(current, queryRestored({}))).toEqual(empty);
  });
});
