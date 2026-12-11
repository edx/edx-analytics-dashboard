import json
import unittest.mock as mock
from pathlib import Path

from analyticsclient.client import Client
from analyticsclient.exceptions import NotFoundError
from analyticsclient.exceptions import TimeoutError as AnalyticsTimeoutError
from ddt import data, ddt, unpack
from django.conf import settings
from django.core.cache import cache
from django.test import TestCase, override_settings
from waffle.testutils import override_switch

from analytics_dashboard.core.cache import get_source_aware_cache
from analytics_dashboard.courses.presenters.course_summaries import CourseSummariesPresenter
from analytics_dashboard.courses.tests import utils
from analytics_dashboard.courses.tests.utils import CourseSamples

_ANOTHER_DEPRECATED_COURSE_ID = 'another/course/id'
SUMMARIES_API = 'analyticsclient.course_summaries.CourseSummaries.course_summaries'

# The course rows of the React course list's tests, with the summary numbers the server must compute for them. The
# JavaScript specs compute the summary cards from the same rows and compare them with the same numbers.
COURSE_LIST_ROWS_FIXTURE = (
    Path(__file__).resolve().parents[3]
    / 'static' / 'apps' / 'course-list' / 'react' / 'spec' / 'fixtures' / 'course-list-rows.json'
)

# Course rows with searches and filters, and the course runs each must give. The JavaScript specs run the same cases
# through the page's search and filters, so the table and the downloaded CSV show the same course runs.
FILTER_CASES_FIXTURE = COURSE_LIST_ROWS_FIXTURE.with_name('course-list-filter-cases.json')


@ddt
class CourseSummariesPresenterTests(TestCase):

    _API_SUMMARIES = {
        CourseSamples.DEPRECATED_DEMO_COURSE_ID: {
            'course_id': CourseSamples.DEPRECATED_DEMO_COURSE_ID,
            'catalog_course_title': 'Deprecated demo course',
            'catalog_course': 'edX+demo.1x',
            'start_date': '2016-03-07T050000',
            'end_date': '2016-04-18T080000',
            'pacing_type': 'instructor_paced',
            'availability': 'Archived',
            'count': 4,
            'cumulative_count': 4,
            'count_change_7_days': 4,
            'passing_users': 2,
            'enrollment_modes': {
                'audit': {
                    'count': 4,
                    'cumulative_count': 4,
                    'count_change_7_days': 4,
                    'passing_users': 2,
                },
                'credit': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'verified': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'professional': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'honor': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                }
            },
            'created': utils.CREATED_DATETIME_STRING,
        },
        CourseSamples.DEMO_COURSE_ID: {
            'course_id': CourseSamples.DEMO_COURSE_ID,
            'catalog_course_title': 'Demo Course',
            'catalog_course': None,
            'start_date': None,
            'end_date': None,
            'pacing_type': None,
            'availability': None,
            'count': 3884,
            'cumulative_count': 5106,
            'count_change_7_days': 0,
            'passing_users': 912,
            'enrollment_modes': {
                'audit': {
                    'count': 832,
                    'cumulative_count': 1007,
                    'count_change_7_days': 0,
                    'passing_users': 800,
                },
                'credit': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'verified': {
                    'count': 12,
                    'cumulative_count': 12,
                    'count_change_7_days': 0,
                    'passing_users': 12,
                },
                'professional': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'honor': {
                    'count': 3040,
                    'cumulative_count': 4087,
                    'count_change_7_days': 0,
                    'passing_users': 100,
                },
                'masters': {
                    'count': 1101,
                    'cumulative_count': 1103,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                }
            },
            'created': utils.CREATED_DATETIME_STRING,
        },
        _ANOTHER_DEPRECATED_COURSE_ID: {
            'course_id': _ANOTHER_DEPRECATED_COURSE_ID,
            'catalog_course_title': None,
            'catalog_course': None,
            'start_date': None,
            'end_date': None,
            'pacing_type': 'instructor_paced',
            'availability': None,
            'count': 0,
            'cumulative_count': 1,
            'count_change_7_days': 0,
            'enrollment_modes': {
                'audit': {
                    'count': 1,
                    'cumulative_count': 1,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'credit': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'verified': {
                    'count': 1,
                    'cumulative_count': 1,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'professional': {
                    'count': 0,
                    'cumulative_count': 0,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'honor': {
                    'count': 1,
                    'cumulative_count': 1,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                },
                'masters': {
                    'count': 10,
                    'cumulative_count': 10,
                    'count_change_7_days': 0,
                    'passing_users': 0,
                }
            },
            'created': utils.CREATED_DATETIME_STRING,
        },
    }

    _PRESENTER_SUMMARIES = {
        CourseSamples.DEPRECATED_DEMO_COURSE_ID:
            _API_SUMMARIES[CourseSamples.DEPRECATED_DEMO_COURSE_ID],
        CourseSamples.DEMO_COURSE_ID:
            _API_SUMMARIES[CourseSamples.DEMO_COURSE_ID],
        _ANOTHER_DEPRECATED_COURSE_ID:
            _API_SUMMARIES[_ANOTHER_DEPRECATED_COURSE_ID],
    }
    _PRESENTER_SUMMARIES[CourseSamples.DEMO_COURSE_ID].update({
        'catalog_course': '',
        'start_date': '',
        'end_date': '',
        'pacing_type': '',
        'availability': '',
    })
    _PRESENTER_SUMMARIES[_ANOTHER_DEPRECATED_COURSE_ID].update({
        'catalog_course': '',
        'catalog_course_title': '',
        'start_date': '',
        'end_date': '',
        'availability': '',
    })

    @data(
        (
            None,
            [
                CourseSamples.DEMO_COURSE_ID,
                CourseSamples.DEPRECATED_DEMO_COURSE_ID,
                _ANOTHER_DEPRECATED_COURSE_ID,
            ],
        ),
        (
            [
                CourseSamples.DEPRECATED_DEMO_COURSE_ID,
                CourseSamples.DEMO_COURSE_ID,
            ],
            [
                CourseSamples.DEMO_COURSE_ID,
                CourseSamples.DEPRECATED_DEMO_COURSE_ID,
            ],
        ),
        (
            [
                CourseSamples.DEMO_COURSE_ID,
            ] * (settings.COURSE_SUMMARIES_IDS_CUTOFF + 1),  # tests filter_summaries
            [
                CourseSamples.DEMO_COURSE_ID,
            ],
        ),
    )
    @unpack
    def test_get_summaries(self, input_course_ids, ouptut_course_ids):
        presenter = CourseSummariesPresenter(Client('base_url'))
        if input_course_ids:
            mock_api_response = [
                self._API_SUMMARIES[course_id] for course_id in input_course_ids
            ]
        else:
            mock_api_response = list(self._API_SUMMARIES.values())
        expected_summaries = [
            self._PRESENTER_SUMMARIES[course_id] for course_id in ouptut_course_ids
        ]

        with mock.patch('analyticsclient.course_summaries.CourseSummaries.course_summaries',
                        mock.Mock(return_value=mock_api_response)):
            actual_summaries, last_updated = presenter.get_course_summaries(course_ids=input_course_ids)
            for actual, expected in zip(actual_summaries, expected_summaries):
                self.assertCountEqual(actual, expected)
            self.assertEqual(last_updated, utils.CREATED_DATETIME)

    def test_no_summaries(self):
        cache.clear()  # previous test has course_ids=None case cached
        presenter = CourseSummariesPresenter(Client('base_url'))
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.course_summaries',
                        mock.Mock(return_value=[])):
            summaries, last_updated = presenter.get_course_summaries()
            self.assertListEqual(summaries, [])
            self.assertIsNone(last_updated)

    def test_get_course_summary_metrics_matches_the_react_fixture(self):
        """ The React page computes the summary cards from the course rows; it must give the server's numbers. """
        fixture = json.loads(COURSE_LIST_ROWS_FIXTURE.read_text(encoding='utf-8'))
        presenter = CourseSummariesPresenter(Client('base_url'))
        self.assertEqual(presenter.get_course_summary_metrics(fixture['rows']), fixture['expected_summary'])

    def test_filter_by_query_gives_the_course_runs_of_the_react_cases(self):
        """ The page's table and the CSV (filtered here) must show the same course runs for the same query. """
        fixture = json.loads(FILTER_CASES_FIXTURE.read_text(encoding='utf-8'))
        for case in fixture['cases']:
            with self.subTest(case['name']):
                summaries = CourseSummariesPresenter.filter_by_query(
                    fixture['rows'], case['search'], case['filters'],
                    CourseSummariesPresenter.programs_by_course(fixture['programs']),
                )
                self.assertEqual([summary['course_id'] for summary in summaries], case['course_ids'])

    def test_filter_by_query_without_a_query_gives_every_summary_in_order(self):
        summaries = [{'course_id': 'b'}, {'course_id': 'a'}]

        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries), summaries)
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', {}, {}), summaries)

    def test_filter_by_query_ignores_a_filter_with_no_values_and_an_unknown_filter(self):
        summaries = [{'course_id': 'a', 'availability': 'Current'}, {'course_id': 'b', 'availability': 'Archived'}]
        filters = {'availability': [], 'colour': ['red']}

        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', filters), summaries)

    def test_filter_by_query_copes_with_missing_and_null_fields(self):
        """ The API may send null for a missing title; a summary with no learner fields has no learners. """
        summaries = [{'course_id': 'a', 'catalog_course_title': None, 'catalog_course': None, 'availability': None}]
        with_learners = {'course_id': 'b', 'b2b_count': 2}

        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, 'a'), summaries)
        unknown = {'availability': ['unknown']}
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', unknown), summaries)
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', {'courses': ['a']}), summaries)
        sales = {'sales': ['b2b']}
        self.assertEqual(
            CourseSummariesPresenter.filter_by_query(summaries + [with_learners], '', sales), [with_learners],
        )
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', {'program_ids': ['p']}, {}), [])

    @data(
        ({'b2b_count': 4}, True),
        ({'b2b_count': 0}, False),
        ({'b2b_count': -1}, False),
        ({'b2b_count': None}, False),
        ({}, False),
    )
    @unpack
    def test_filter_by_query_sales_and_funding_need_learners_in_the_segment(self, summary, expected):
        summary = {**summary, 'course_id': 'a'}
        # Another summary has the counts, so the filter is applied (see the date range test below).
        other = {'course_id': 'b', 'b2b_count': 0, 'b2c_count': 3}
        result = CourseSummariesPresenter.filter_by_query([summary, other], '', {'sales': ['b2b']})

        self.assertEqual(result == [summary], expected)

    def test_filter_by_query_skips_sales_and_funding_while_no_summary_has_their_counts(self):
        """ For a date range the API sends the counts as null: the file keeps its rows, as the page does. """
        summaries = [
            {'course_id': 'a', 'availability': 'Current', 'b2b_count': None, 'b2c_count': None,
             'subscription_count': None, 'alacarte_count': None},
            {'course_id': 'b', 'availability': 'Archived', 'b2b_count': None, 'b2c_count': None,
             'subscription_count': None, 'alacarte_count': None},
        ]

        for filters in ({'sales': ['b2b']}, {'funding': ['subscription']}, {'sales': ['b2c'], 'funding': ['alacarte']}):
            with self.subTest(filters):
                self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', filters), summaries)
        both = {'sales': ['b2b'], 'availability': ['Archived']}
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', both), summaries[1:])

    def test_filter_by_query_sales_and_funding_read_only_their_own_segments(self):
        """ A value that is not a segment of the filter matches nothing, and never reads another field. """
        summaries = [{'course_id': 'a', 'cumulative_count': 50, 'b2b_count': 4, 'subscription_count': 3}]

        for filters in ({'sales': ['cumulative']}, {'sales': ['subscription']}, {'funding': ['b2b']}):
            with self.subTest(filters):
                self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', filters), [])
        sales = {'sales': ['cumulative', 'b2b']}
        funding = {'funding': ['subscription']}
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', sales), summaries)
        self.assertEqual(CourseSummariesPresenter.filter_by_query(summaries, '', funding), summaries)

    def test_programs_by_course(self):
        programs = [
            {'program_id': 'p1', 'course_ids': ['a', 'b', 'a']},
            {'program_id': 'p2', 'course_ids': ['b']},
            {'program_id': 'p3', 'course_ids': []},
        ]

        by_course = CourseSummariesPresenter.programs_by_course(programs)

        self.assertEqual(by_course, {'a': [programs[0]], 'b': [programs[0], programs[1]]})
        self.assertEqual(CourseSummariesPresenter.programs_by_course(None), {})

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30)
    @data(None, [CourseSamples.DEMO_COURSE_ID, CourseSamples.DEPRECATED_DEMO_COURSE_ID])
    def test_summaries_not_found(self, course_ids):
        """ A 404 from the API, when none of the courses has summaries, is an empty list that is not cached. """
        cache.clear()
        client = Client('base_url', timeout=10)
        api = mock.Mock(side_effect=NotFoundError('not found'))
        with mock.patch(SUMMARIES_API, api):
            presenter = CourseSummariesPresenter(client)
            self.assertEqual(presenter.get_course_summaries(course_ids), ([], None))
            self.assertEqual(presenter.get_course_summaries(course_ids), ([], None))
        self.assertEqual(api.call_count, 2)
        self.assertEqual(client.timeout, 10)

    def test_get_course_summary_metrics(self):
        presenter = CourseSummariesPresenter(Client('base_url'))
        metrics = presenter.get_course_summary_metrics(self._PRESENTER_SUMMARIES.values())
        expected = {
            'total_enrollment': 5111,
            'current_enrollment': 3888,
            'enrollment_change_7_days': 4,
            'verified_enrollment': 13,
            'masters_enrollment': 1111,
        }
        self.assertEqual(metrics, expected)

    def test_a_date_range_is_requested_with_the_range_parameters(self):
        presenter = CourseSummariesPresenter(Client('base_url'))
        course_ids = [CourseSamples.DEMO_COURSE_ID]
        api_summaries = [self._API_SUMMARIES[CourseSamples.DEMO_COURSE_ID]]
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request',
                        mock.Mock(return_value=api_summaries)) as do_request:
            with mock.patch('analyticsclient.course_summaries.CourseSummaries.course_summaries') as all_time:
                summaries, _ = presenter.get_course_summaries(course_ids, date_range={'last_days': 30})

        all_time.assert_not_called()
        do_request.assert_called_once_with(
            course_ids=course_ids, data={'exclude': ['programs', 'passing_users'], 'last_days': 30},
        )
        self.assertEqual([summary['course_id'] for summary in summaries], course_ids)

    def test_each_date_range_of_the_full_list_has_its_own_cache(self):
        cache.clear()
        presenter = CourseSummariesPresenter(Client('base_url'))
        all_time = [self._API_SUMMARIES[CourseSamples.DEMO_COURSE_ID]]
        last_week = [dict(self._API_SUMMARIES[CourseSamples.DEMO_COURSE_ID], count=1)]
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.course_summaries',
                        mock.Mock(return_value=all_time)):
            with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request',
                            mock.Mock(return_value=last_week)) as do_request:
                self.assertEqual(presenter.get_course_summaries()[0][0]['count'], all_time[0]['count'])
                self.assertEqual(presenter.get_course_summaries(date_range={'last_days': 7})[0][0]['count'], 1)
                # Read again: from the cache, and each from its own.
                self.assertEqual(presenter.get_course_summaries(date_range={'last_days': 7})[0][0]['count'], 1)
                self.assertEqual(presenter.get_course_summaries()[0][0]['count'], all_time[0]['count'])

        do_request.assert_called_once()
        cache.clear()

    def test_the_full_list_of_a_custom_date_range_is_not_cached(self):
        """ Any pair of dates is a custom range, so caching each would fill the cache; only the presets are cached. """
        cache.clear()
        presenter = CourseSummariesPresenter(Client('base_url'))
        date_range = {'start_date': '2026-10-21', 'end_date': '2026-10-24'}
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request',
                        mock.Mock(return_value=list(self._API_SUMMARIES.values()))) as do_request:
            presenter.get_course_summaries(date_range=date_range)
            presenter.get_course_summaries(date_range=date_range)

        # Asked twice, fetched twice: the first answer was not cached.
        self.assertEqual(do_request.call_count, 2)
        cache.clear()

    def test_a_date_range_above_the_course_ids_cutoff_requests_the_full_list_for_the_range(self):
        cache.clear()
        presenter = CourseSummariesPresenter(Client('base_url'))
        course_ids = [CourseSamples.DEMO_COURSE_ID] * (settings.COURSE_SUMMARIES_IDS_CUTOFF + 1)
        date_range = {'start_date': '2026-10-21', 'end_date': '2026-10-24'}
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request',
                        mock.Mock(return_value=list(self._API_SUMMARIES.values()))) as do_request:
            summaries, _ = presenter.get_course_summaries(course_ids, date_range=date_range)

        do_request.assert_called_once_with(
            course_ids=None, data={'exclude': ['programs', 'passing_users'], **date_range},
        )
        self.assertEqual([summary['course_id'] for summary in summaries], [CourseSamples.DEMO_COURSE_ID])
        cache.clear()

    def test_filter_summaries_without_course_ids(self):
        """ Without course IDs, every summary is kept. """
        summaries = list(self._API_SUMMARIES.values())
        self.assertListEqual(CourseSummariesPresenter.filter_summaries(summaries), summaries)

    def mock_summaries_api(self, client=None, timeouts=None):
        """ Returns a mock of the summaries API call that answers for the requested courses.

        If timeouts is a list, the client's timeout at the time of each call is appended to it.
        """
        def course_summaries(course_ids=None, **_kwargs):
            if timeouts is not None:
                timeouts.append(client.timeout)
            return [self._API_SUMMARIES[course_id] for course_id in course_ids or self._API_SUMMARIES]
        return mock.Mock(side_effect=course_summaries)

    def test_course_set_summaries_cached(self):
        """ The same course set, in any order and with duplicates, is fetched once and then read from the cache. """
        cache.clear()
        course_ids = [CourseSamples.DEMO_COURSE_ID, CourseSamples.DEPRECATED_DEMO_COURSE_ID]
        api = self.mock_summaries_api()
        with mock.patch(SUMMARIES_API, api):
            presenter = CourseSummariesPresenter(Client('base_url'))
            summaries, _last_updated = presenter.get_course_summaries(course_ids)
            for same_courses in (list(reversed(course_ids)), course_ids + course_ids):
                self.assertEqual(presenter.get_course_summaries(same_courses)[0], summaries)
        api.assert_called_once()

    def test_course_set_summaries_cached_separately(self):
        """ A different course set, API URL or set of excluded fields gets its own cache entry. """
        cache.clear()
        api = self.mock_summaries_api()
        with mock.patch(SUMMARIES_API, api):
            with override_switch('enable_course_passing', active=False):
                CourseSummariesPresenter(Client('base_url')).get_course_summaries([CourseSamples.DEMO_COURSE_ID])
                CourseSummariesPresenter(Client('base_url')).get_course_summaries(
                    [CourseSamples.DEPRECATED_DEMO_COURSE_ID]
                )
                CourseSummariesPresenter(Client('other_url')).get_course_summaries([CourseSamples.DEMO_COURSE_ID])
            with override_switch('enable_course_passing', active=True):
                CourseSummariesPresenter(Client('base_url')).get_course_summaries([CourseSamples.DEMO_COURSE_ID])
        self.assertEqual(api.call_count, 4)

    def test_course_set_date_ranges_cached_by_preset_only(self):
        """ A course set has its own cache entry per last-days preset, apart from All Time; a custom range has none. """
        cache.clear()
        course_ids = [CourseSamples.DEMO_COURSE_ID]
        api = self.mock_summaries_api()
        with mock.patch(SUMMARIES_API, api):
            with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request',
                            mock.Mock(return_value=[self._API_SUMMARIES[CourseSamples.DEMO_COURSE_ID]])) as do_request:
                presenter = CourseSummariesPresenter(Client('base_url'))
                custom = {'start_date': '2026-10-21', 'end_date': '2026-10-24'}
                for date_range in (None, {'last_days': 7}, {'last_days': 30}, custom):
                    presenter.get_course_summaries(course_ids, date_range=date_range)
                    presenter.get_course_summaries(course_ids, date_range=date_range)
        api.assert_called_once()
        # Once for each preset, twice for the custom range.
        self.assertEqual(do_request.call_count, 4)
        cache.clear()

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30)
    def test_course_set_date_range_not_found_and_timeout(self):
        """ A date range is fetched with the course set's timeout, and a 404 is an empty list, as for All Time. """
        cache.clear()
        client = Client('base_url', timeout=10)
        timeouts = []

        def not_found(**_kwargs):
            timeouts.append(client.timeout)
            raise NotFoundError('not found')

        do_request = mock.Mock(side_effect=not_found)
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request', do_request):
            summaries = CourseSummariesPresenter(client).get_course_summaries(
                [CourseSamples.DEMO_COURSE_ID], date_range={'last_days': 7},
            )
        self.assertEqual(summaries, ([], None))
        self.assertEqual(timeouts, [30])
        self.assertEqual(client.timeout, 10)
        cache.clear()

    def test_empty_course_list_not_cached(self):
        """ An empty list of course IDs is fetched every time, as before. """
        cache.clear()
        api = mock.Mock(return_value=[])
        with mock.patch(SUMMARIES_API, api):
            presenter = CourseSummariesPresenter(Client('base_url'))
            presenter.get_course_summaries([])
            presenter.get_course_summaries([])
        self.assertEqual(api.call_count, 2)

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30)
    def test_full_list_keeps_cache_key_and_uses_summaries_timeout(self):
        """
        The full list keeps its shared cache key and uses COURSE_SUMMARIES_API_TIMEOUT, then the client's timeout is
        restored.
        """
        cache.clear()
        client = Client('base_url', timeout=10)
        timeouts = []
        with mock.patch(SUMMARIES_API, self.mock_summaries_api(client, timeouts)):
            CourseSummariesPresenter(client).get_course_summaries()
        self.assertEqual(timeouts, [30])
        self.assertEqual(client.timeout, 10)
        self.assertIsNotNone(get_source_aware_cache(CourseSummariesPresenter.CACHE_KEY, client))

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30, COURSE_SUMMARIES_IDS_CUTOFF=1)
    def test_over_cutoff_uses_summaries_timeout(self):
        """ A user with more courses than the cutoff gets the full list, with COURSE_SUMMARIES_API_TIMEOUT. """
        cache.clear()
        client = Client('base_url', timeout=10)
        timeouts = []
        with mock.patch(SUMMARIES_API, self.mock_summaries_api(client, timeouts)):
            CourseSummariesPresenter(client).get_course_summaries(
                [CourseSamples.DEMO_COURSE_ID, CourseSamples.DEPRECATED_DEMO_COURSE_ID],
            )
        self.assertEqual(timeouts, [30])
        self.assertEqual(client.timeout, 10)
        cache.clear()

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30)
    def test_full_list_date_range_uses_summaries_timeout(self):
        """ A date range for all courses, the Timeframe of global staff, uses COURSE_SUMMARIES_API_TIMEOUT. """
        cache.clear()
        client = Client('base_url', timeout=10)
        timeouts = []

        def record_timeout(**_kwargs):
            timeouts.append(client.timeout)
            return []

        do_request = mock.Mock(side_effect=record_timeout)
        with mock.patch('analyticsclient.course_summaries.CourseSummaries.do_request', do_request):
            CourseSummariesPresenter(client).get_course_summaries(date_range={'last_days': 30})
        self.assertEqual(timeouts, [30])
        self.assertEqual(client.timeout, 10)
        cache.clear()

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30)
    def test_course_set_timeout(self):
        """ The summaries of a course set use COURSE_SUMMARIES_API_TIMEOUT, then the client's timeout is restored. """
        cache.clear()
        client = Client('base_url', timeout=10)
        timeouts = []
        with mock.patch(SUMMARIES_API, self.mock_summaries_api(client, timeouts)):
            CourseSummariesPresenter(client).get_course_summaries([CourseSamples.DEMO_COURSE_ID])
        self.assertEqual(timeouts, [30])
        self.assertEqual(client.timeout, 10)

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=None)
    def test_course_set_uses_client_timeout_without_setting(self):
        """ Without COURSE_SUMMARIES_API_TIMEOUT, the summaries of a course set use the client's own timeout. """
        cache.clear()
        client = Client('base_url', timeout=25)
        timeouts = []
        with mock.patch(SUMMARIES_API, self.mock_summaries_api(client, timeouts)):
            CourseSummariesPresenter(client).get_course_summaries([CourseSamples.DEMO_COURSE_ID])
        self.assertEqual(timeouts, [25])

    @override_settings(COURSE_SUMMARIES_API_TIMEOUT=30)
    def test_course_set_timeout_restored_after_error(self):
        """ The client's timeout is restored when the summaries call fails. """
        cache.clear()
        client = Client('base_url', timeout=10)
        with mock.patch(SUMMARIES_API, mock.Mock(side_effect=AnalyticsTimeoutError)):
            with self.assertRaises(AnalyticsTimeoutError):
                CourseSummariesPresenter(client).get_course_summaries([CourseSamples.DEMO_COURSE_ID])
        self.assertEqual(client.timeout, 10)
