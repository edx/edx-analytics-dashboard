import { createSlice } from '@reduxjs/toolkit';

import { isDate } from 'course-list/react/state/values';

// What the user has chosen.
//   search:  the text in the search box
//   filters: { <filter id>: [selected values] }; a filter with nothing selected is absent
//   sort:    { key: <column id>, dir: 'asc' | 'desc' }
//   page:    1-based page of the table
//   timeframe: { range: 'all' | '7d' | '30d' | '60d' | 'custom', from, to } (dates as YYYY-MM-DD, '' when not set;
//            only Custom has them)
export const DEFAULT_SORT = { key: 'catalog_course_title', dir: 'asc' };
export const DEFAULT_TIMEFRAME = { range: 'all', from: '', to: '' };

// The Timeframe's ranges of a fixed number of days (components/controls/TimeframeDropdown.jsx).
const PRESETS = ['7d', '30d', '60d'];

/**
 * Whether a timeframe has other numbers than All Time: a range of days, or Custom with both its dates, real YYYY-MM-DD
 * dates with From not after To (otherwise the server shows All Time, and so does the page). A date field can report
 * a year of five digits (20261-03-01), which the server can't read.
 */
export function isRange({ range, from, to }) {
  return PRESETS.indexOf(range) !== -1 || (range === 'custom' && isDate(from) && isDate(to) && from <= to);
}

// The rows a timeframe shows: those of its range, or All Time's (a Custom without both dates shows All Time too).
const rowsOf = timeframe => (isRange(timeframe) ? `${timeframe.range} ${timeframe.from} ${timeframe.to}` : 'all');

const INITIAL_QUERY = {
  search: '', filters: {}, sort: DEFAULT_SORT, page: 1, timeframe: DEFAULT_TIMEFRAME,
};

const querySlice = createSlice({
  name: 'query',
  initialState: INITIAL_QUERY,
  reducers: {
    // The query read from the page's address (platform/url-state.js, already checked): what it doesn't have goes back
    // to the start, so opening the plain address shows the full list again.
    queryRestored: (state, action) => ({ ...INITIAL_QUERY, ...action.payload }),
    // A new search, filter or sort starts again at the first page.
    searchChanged: (state, action) => ({ ...state, search: String(action.payload), page: 1 }),
    filterChanged: (state, action) => {
      const { id, values } = action.payload;
      const filters = { ...state.filters };
      if (values.length) {
        filters[id] = values;
      } else {
        delete filters[id];
      }
      return { ...state, filters, page: 1 };
    },
    // payload: { key, dir }. The table decides the direction (numbers start descending), so it is set, not toggled.
    sortChanged: (state, action) => {
      const { key, dir } = action.payload;
      return { ...state, sort: { key, dir: dir === 'desc' ? 'desc' : 'asc' }, page: 1 };
    },
    pageChanged: (state, action) => (
      Number.isInteger(action.payload) && action.payload >= 1 ? { ...state, page: action.payload } : state
    ),
    // payload: { range, from, to }. A timeframe with other rows starts again at the first page too; one that shows the
    // same rows (choosing Custom, or setting its first date, still shows All Time) keeps the page.
    timeframeChanged: (state, action) => {
      const timeframe = { ...DEFAULT_TIMEFRAME, ...action.payload };
      return { ...state, timeframe, page: rowsOf(timeframe) === rowsOf(state.timeframe) ? state.page : 1 };
    },
    // The Clear link of the applied filters: every filter and the timeframe go back to the start. The search and the
    // sort are kept: they aren't filters, and have their own controls.
    filtersCleared: state => ({
      ...state, filters: {}, timeframe: DEFAULT_TIMEFRAME, page: 1,
    }),
  },
});

export const {
  searchChanged, filterChanged, sortChanged, pageChanged, queryRestored, timeframeChanged, filtersCleared,
} = querySlice.actions;
export const selectQuery = state => state.query;

export default querySlice.reducer;
