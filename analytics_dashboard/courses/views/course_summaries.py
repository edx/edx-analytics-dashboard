import logging
from contextlib import contextmanager

from analyticsclient.exceptions import TimeoutError as AnalyticsTimeoutError
from braces.views import LoginRequiredMixin
from django.core.exceptions import PermissionDenied
from django.http import Http404
from django.urls import reverse
from django.utils.translation import gettext_lazy as _
from rest_framework_csv.renderers import CSVRenderer
from waffle import switch_is_active

from analytics_dashboard.core.exceptions import ServiceUnavailableError
from analytics_dashboard.core.utils import remove_keys
from analytics_dashboard.courses import permissions
from analytics_dashboard.courses.presenters.course_summaries import CourseSummariesPresenter
from analytics_dashboard.courses.presenters.programs import ProgramsPresenter
from analytics_dashboard.courses.views import (
    CourseAPIMixin,
    LastUpdatedView,
    LazyEncoderMixin,
    TemplateView,
    TrackedViewMixin,
    AnalyticsV1Mixin,
)
from analytics_dashboard.courses.views.csv import DatetimeCSVResponseMixin
from analytics_dashboard.courses.waffle import react_course_list_enabled

logger = logging.getLogger(__name__)


@contextmanager
def _service_unavailable_on_timeout(user, courses):
    """
    Shows the 503 page instead of a 500 when an Analytics API call for the course list times out.
    """
    try:
        yield
    except AnalyticsTimeoutError as e:
        logger.warning(
            'The Analytics API timed out on the course list for user %s with %s courses: %s',
            user.id, 'all' if courses is None else len(courses), e,
        )
        raise ServiceUnavailableError from e


class CourseIndex(AnalyticsV1Mixin, CourseAPIMixin, LoginRequiredMixin, TrackedViewMixin, LastUpdatedView,
                  LazyEncoderMixin, TemplateView):
    template_name = 'courses/index.html'
    page_title = _('Courses')
    page_name = {
        'scope': 'insights',
        'lens': 'home',
        'report': '',
        'depth': ''
    }
    # Translators: Do not translate UTC.
    update_message = _('Course summary data was last updated %(update_date)s at %(update_time)s UTC.')

    def get_context_data(self, **kwargs):
        context = super().get_context_data(**kwargs)
        user = self.request.user
        courses = permissions.get_user_course_permissions(user)
        if courses is not None and not courses:  # None means every course
            # The user is probably not a course administrator and should not be using this application.
            raise PermissionDenied

        summaries_presenter = CourseSummariesPresenter(analytics_client=self.analytics_client)
        with _service_unavailable_on_timeout(user, courses):
            summaries, last_updated = summaries_presenter.get_course_summaries(courses)
        summary = summaries_presenter.get_course_summary_metrics(summaries)
        react_enabled = react_course_list_enabled(self.request)

        context.update({
            'update_message': self.get_last_updated_message(last_updated)
        })

        enable_course_filters = switch_is_active('enable_course_filters')
        data = {
            'course_list_json': summaries,
            'enable_course_filters': enable_course_filters,
            'enable_passing_users': switch_is_active('enable_course_passing'),
            'course_list_download_url': reverse('courses:index_csv'),
        }

        if enable_course_filters:
            programs_presenter = ProgramsPresenter(analytics_client=self.analytics_client)
            with _service_unavailable_on_timeout(user, courses):
                programs = programs_presenter.get_programs(course_ids=courses)
            data['programs_json'] = programs

        if react_enabled:
            # Only sent when the flag is on, so the flag-off page data stays exactly as it was.
            data['enable_react_course_list'] = True
            data['summary'] = summary
            data['summary_text'] = {
                'total_enrollment': {
                    # Same message IDs as courses/index.html, so both versions of the card show the same translations.
                    'label': _('Total Enrollment'),
                    'tooltip': _('Total enrollments across all of your courses.'),
                },
            }

        context['js_data']['course'] = data
        context['page_data'] = self.get_page_data(context)
        context['summary'] = summary
        context['enable_react_course_list'] = react_enabled

        return context


class CourseIndexCSV(AnalyticsV1Mixin, CourseAPIMixin, LoginRequiredMixin, DatetimeCSVResponseMixin, TemplateView):

    csv_filename_suffix = 'course-list'
    # Note: we are not using the DRF "renderer_classes" field here because this is a Django view, not a DRF view.
    # We will call the render function on the renderer directly instead.
    renderer = CSVRenderer()
    exclude_fields = {
        '': ('created',),
        'enrollment_modes': {
            'audit': ('count_change_7_days',),
            'credit': ('count_change_7_days',),
            'honor': ('count_change_7_days',),
            'professional': ('count_change_7_days',),
            'verified': ('count_change_7_days',),
            'masters': ('count_change_7_days',),
        }
    }
    # The fields of the course list download. The API also sends fields for the new React course list (engagement,
    # sales and funding counts); they are left out so this file keeps its columns.
    legacy_fields = (
        'availability', 'catalog_course', 'catalog_course_title', 'count', 'count_change_7_days', 'course_id',
        'cumulative_count', 'end_date', 'enrollment_modes', 'pacing_type', 'passing_users', 'program_ids',
        'program_titles', 'recent_count_change', 'start_date',
    )

    def get_data(self):
        user = self.request.user
        courses = permissions.get_user_course_permissions(user)
        if courses is not None and not courses:  # None means every course
            # The user is probably not a course administrator and should not be using this application.
            raise PermissionDenied

        enable_course_filters = switch_is_active('enable_course_filters')

        presenter = CourseSummariesPresenter(analytics_client=self.analytics_client)
        with _service_unavailable_on_timeout(user, courses):
            summaries, _ = presenter.get_course_summaries(courses)

        if not summaries:
            # Instead of returning a useless blank CSV, return a 404 error
            raise Http404

        # Exclude specified fields from each summary entry
        summaries = [remove_keys(summary, self.exclude_fields) for summary in summaries]

        if enable_course_filters:
            # Add list of associated program IDs to each summary entry
            programs_presenter = ProgramsPresenter(analytics_client=self.analytics_client)
            with _service_unavailable_on_timeout(user, courses):
                programs = programs_presenter.get_programs(course_ids=courses)
            for summary in summaries:
                summary_programs = [program for program in programs if summary['course_id'] in program['course_ids']]
                summary['program_ids'] = ' | '.join([program['program_id'] for program in summary_programs])
                summary['program_titles'] = ' | '.join([program['program_title'] for program in summary_programs])

        summaries = [
            {field: value for field, value in summary.items() if field in self.legacy_fields} for summary in summaries
        ]
        summaries_csv = self.renderer.render(summaries)
        return summaries_csv
