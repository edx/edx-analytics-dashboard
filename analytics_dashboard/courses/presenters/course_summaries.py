from analyticsclient.constants import enrollment_modes
from analyticsclient.exceptions import NotFoundError
from django.conf import settings
from waffle import switch_is_active

from analytics_dashboard.core.cache import get_source_aware_cache, set_source_aware_cache
from analytics_dashboard.core.utils import sanitize_cache_key
from analytics_dashboard.courses.presenters import BasePresenter


class CourseSummariesPresenter(BasePresenter):
    """ Presenter for the course enrollment data. """

    CACHE_KEY = 'summaries'
    NON_NULL_STRING_FIELDS = ['course_id', 'catalog_course', 'catalog_course_title',
                              'start_date', 'end_date', 'pacing_type', 'availability']

    @staticmethod
    def filter_summaries(all_summaries, course_ids=None):
        """Filter results to just the course IDs specified."""
        if course_ids is None:
            return all_summaries
        return [summary for summary in all_summaries if summary['course_id'] in course_ids]

    # The values of the Sales Model and Funding Model filters. Each reads the summary field `<value>_count`; only these
    # names are read, so a value from a URL can't make the filter read another field.
    SEGMENTS = {
        'sales': ('b2b', 'b2c'),
        'funding': ('subscription', 'alacarte'),
    }

    @staticmethod
    def programs_by_course(programs):
        """ Returns {course ID: [the programs the course belongs to]} from the API's programs, in their order. """
        by_course = {}
        for program in programs or []:
            for course_id in set(program['course_ids']):
                by_course.setdefault(course_id, []).append(program)
        return by_course

    @staticmethod
    def total_paid_enrollment(summary):
        """
        Returns the summary's subscription plus a la carte learners, or None unless it has both counts (the API
        sends them only from Snowflake). The React page computes its column the same way (platform/course-rows.js).
        """
        subscription = summary.get('subscription_count')
        alacarte = summary.get('alacarte_count')
        if subscription is None or alacarte is None:
            return None
        return subscription + alacarte

    @classmethod
    def _has_learners(cls, summary, filter_id, values):
        """ Whether the summary has learners in one of the selected segments of the Sales or Funding filter. """
        for segment in cls.SEGMENTS[filter_id]:
            count = summary.get(f'{segment}_count')
            if segment in values and isinstance(count, (int, float)) and count > 0:
                return True
        return False

    @classmethod
    def filter_by_query(cls, summaries, search='', filters=None, programs_by_course=None):
        """
        Returns the summaries that match the search and the filters of the course list page, in their order.

        The rules are the page's (static/apps/course-list/react/state/selectors.js and registries/filters.js), and the
        shared fixture spec/fixtures/course-list-filter-cases.json holds cases that both implementations must pass:
        - search: a summary matches when any word of the text is part of its title or course ID, ignoring case;
        - filters: {filter id: [selected values]}. The values of one filter are alternatives, the filters and the
          search narrow each other. A filter without values is not applied. The ids are availability (a missing one
          is 'unknown'), pacing_type, program_ids (the programs the course belongs to, from `programs_by_course`),
          courses (the catalog course, or the course ID when it has none), and sales and funding, which match a
          summary that has learners in a selected segment (see SEGMENTS; any other value matches nothing). While no
          summary has the counts of Sales or Funding (a date range), that filter is not applied.
        """
        words = (search or '').lower().split()
        selected = {key: set(values) for key, values in (filters or {}).items() if values}
        # Sales and Funding are skipped while no summary has their counts: the API sends them as null for a date range,
        # and the page then skips them too (filters waiting for data, see selectors.js), so the file keeps its rows.
        for filter_id, segments in cls.SEGMENTS.items():
            if filter_id in selected and not any(
                summary.get(f'{segment}_count') is not None for summary in summaries for segment in segments
            ):
                del selected[filter_id]
        programs_by_course = programs_by_course or {}

        # Each check says whether a summary matches the selected values of one filter.
        checks = {
            'availability': lambda summary, values: (summary.get('availability') or 'unknown') in values,
            'pacing_type': lambda summary, values: summary.get('pacing_type') in values,
            'program_ids': lambda summary, values: any(
                program['program_id'] in values for program in programs_by_course.get(summary['course_id'], [])
            ),
            'courses': lambda summary, values: (summary.get('catalog_course') or summary['course_id']) in values,
            'sales': lambda summary, values: cls._has_learners(summary, 'sales', values),
            'funding': lambda summary, values: cls._has_learners(summary, 'funding', values),
        }

        def matches_filters(summary):
            return all(checks[key](summary, values) for key, values in selected.items() if key in checks)

        def matches_search(summary):
            text = f"{summary.get('catalog_course_title') or ''} {summary['course_id']}".lower()
            return not words or any(word in text for word in words)

        return [summary for summary in summaries if matches_search(summary) and matches_filters(summary)]

    def _get_cache_key(self, course_ids, exclude, date_range=None):
        """Returns the cache key for the requested summaries, or None if they should not be cached.

        The full list has one key per date range. A set of course IDs gets a key built from the API URL (which
        includes the API version), the excluded fields, the date range and the course IDs. Only All Time and the
        Timeframe's last-days presets are cached (see _is_cached_range).
        """
        if not self._is_cached_range(date_range):
            return None
        range_parts = [f'{key}-{value}' for key, value in sorted((date_range or {}).items())]
        if course_ids is None:
            return '_'.join([self.CACHE_KEY] + range_parts)
        if not course_ids:
            return None
        key = '|'.join(
            [self.client.base_url, ','.join(sorted(exclude))] + range_parts + [','.join(sorted(set(course_ids)))]
        )
        return f'{self.CACHE_KEY}_{sanitize_cache_key(key)}'

    @staticmethod
    def _is_cached_range(date_range):
        """
        Whether the summaries of a date range are cached: All Time and the Timeframe's last-days presets only. A custom
        range can be any pair of dates, so caching each one would fill the cache with lists that are rarely asked for
        again.
        """
        return not date_range or 'last_days' in date_range

    def _get_summaries(self, course_ids=None, date_range=None):
        """Returns list of course summaries.

        Summaries are read from the cache. If they are not cached, they are fetched from the analytics data API
        and cached, except for a custom date range (see _is_cached_range). If the API has no summaries for the
        courses, an empty list is returned and not cached.
        """
        exclude = ['programs']  # we make a separate call to the programs endpoint
        if not switch_is_active('enable_course_passing'):
            exclude.append('passing_users')
        cache_key = self._get_cache_key(course_ids, exclude, date_range)

        summaries = None
        if cache_key:
            summaries = get_source_aware_cache(cache_key, self.client)
        if summaries is None:
            timeout = self.client.timeout
            if settings.COURSE_SUMMARIES_API_TIMEOUT:
                # Course summaries can take longer than other calls, so they can have their own timeout. The full
                # list (global staff, and users with more courses than COURSE_SUMMARIES_IDS_CUTOFF) is the slowest of
                # all, so it uses it too. Views create a client for each request, so this does not change other
                # requests' timeout.
                self.client.timeout = settings.COURSE_SUMMARIES_API_TIMEOUT
            try:
                if date_range:
                    # The client library has no date range arguments, so the request is made with its parameters.
                    summaries = self.client.course_summaries().do_request(
                        course_ids=course_ids, data={'exclude': exclude, **date_range},
                    )
                else:
                    summaries = self.client.course_summaries().course_summaries(course_ids=course_ids, exclude=exclude)
            except NotFoundError:
                # The API returns a 404 when none of the courses has summaries yet, for example new courses. Not
                # caching the empty list lets the courses show up as soon as their summaries exist.
                return []
            finally:
                self.client.timeout = timeout
            summaries = [
                {
                    field: (
                        '' if val is None and field in self.NON_NULL_STRING_FIELDS
                        else val
                    )
                    for field, val in summary.items()
                } for summary in summaries
            ]
            if cache_key:
                set_source_aware_cache(
                    cache_key,
                    summaries,
                    self.client,
                    settings.COURSE_SUMMARIES_CACHE_TIMEOUT,
                )
        return summaries

    def _get_last_updated(self, summaries):
        # all the create times should be the same, so just use the first one
        if summaries:
            summary = summaries[0]
            return self.parse_api_datetime(summary['created'])
        return None

    def get_course_summaries(self, course_ids=None, date_range=None):
        """
        Returns course summaries that match those listed in course_ids.  If
        no course IDs provided, all data will be returned.

        date_range is the Analytics API's date range, {'last_days': N} or {'start_date': 'YYYY-MM-DD', 'end_date':
        'YYYY-MM-DD'}: the enrollment counts are then those of the range (see the API's course_summaries endpoint).
        """
        if course_ids and len(course_ids) > settings.COURSE_SUMMARIES_IDS_CUTOFF:
            # Request all courses from the Analytics API and filter here
            all_summaries = self._get_summaries(date_range=date_range)
            summaries = self.filter_summaries(all_summaries, course_ids)
        else:
            # Request courses only in ID list from the Analytics API
            summaries = self._get_summaries(course_ids=course_ids, date_range=date_range)

        # sort by title by default with "None" values at the end
        summaries = sorted(
            summaries,
            key=lambda x: (not x['catalog_course_title'], x['catalog_course_title']))

        return summaries, self._get_last_updated(summaries)

    def get_course_summary_metrics(self, summaries):
        total = 0
        current = 0
        week_change = 0
        verified = 0
        masters = 0
        for s in summaries:
            total += s.get('cumulative_count', 0)
            current += s.get('count', 0)
            week_change += s.get('count_change_7_days', 0)
            modes = s.get('enrollment_modes', {})
            verified += modes.get(enrollment_modes.VERIFIED, {}).get('count', 0)
            masters += modes.get(enrollment_modes.MASTERS, {}).get('count', 0)

        summary = {
            'total_enrollment': total,
            'current_enrollment': current,
            'enrollment_change_7_days': week_change,
            'verified_enrollment': verified,
            'masters_enrollment': masters,
        }

        return summary
