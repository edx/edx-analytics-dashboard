import { createSlice } from '@reduxjs/toolkit';

// rows:     the course runs as the server sent them (only the valid ones)
// programs: the programs as sent by the server (program_id, program_title, course_ids)
// status:   'loading' until the page data is read, then 'ready'; 'unavailable' when the server sent no course data;
//           'error' when the data is malformed. 'loading' again while the rows of another Timeframe are fetched
//           (platform/course-rows-for-range.js), and after Try again on an error.
export const initialState = { rows: [], programs: [], status: 'loading' };

const isObject = value => typeof value === 'object' && value !== null;

/**
 * Splits raw course rows into the valid ones (objects with a non-empty string course_id) and the number
 * rejected. Invalid rows are never stored.
 */
export function acceptValidRows(rawRows) {
  const rows = rawRows.filter(row => isObject(row) && typeof row.course_id === 'string' && row.course_id !== '');
  return { rows, rejectedCount: rawRows.length - rows.length };
}

const coursesSlice = createSlice({
  name: 'courses',
  initialState,
  reducers: {
    coursesLoaded: (state, action) => ({
      rows: action.payload.rows,
      programs: action.payload.programs,
      status: 'ready',
    }),
    // The rows and programs stay until the new ones come.
    coursesLoading: state => ({ ...state, status: 'loading' }),
    // No course data (for example a Timeframe range without any): the rows of before go, so the summary cards and the
    // filter options don't keep showing them.
    coursesUnavailable: state => ({ ...state, rows: [], status: 'unavailable' }),
    coursesFailed: state => ({ ...state, status: 'error' }),
    // The Try again button of the error state: platform/course-rows-for-range.js asks again for the range that failed.
    // Only an error can be retried.
    coursesRetried: state => (state.status === 'error' ? { ...state, status: 'loading' } : state),
  },
});

export const {
  coursesLoaded, coursesLoading, coursesUnavailable, coursesFailed, coursesRetried,
} = coursesSlice.actions;

export const selectStatus = state => state.courses.status;

export default coursesSlice.reducer;
