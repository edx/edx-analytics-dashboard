import PropTypes from 'prop-types';
import { useDispatch, useSelector } from 'react-redux';

import SectionBoundary from 'course-list/react/components/SectionBoundary';
import ErrorState from 'course-list/react/components/status/ErrorState';
import { isRange } from 'course-list/react/platform/course-rows-for-range';
import { coursesRetried, selectStatus } from 'course-list/react/state/courses-slice';
import ControlsSection from 'course-list/react/widgets/ControlsSection';
import ResultsSection from 'course-list/react/widgets/ResultsSection';
import SummarySection from 'course-list/react/widgets/SummarySection';

// The heading of the page section (<section aria-labelledby>) that holds a node.
function sectionHeading(node) {
  let section = node;
  while (section && section.tagName !== 'SECTION') {
    section = section.parentNode;
  }
  return section ? document.getElementById(section.getAttribute('aria-labelledby')) : null;
}

// The error state of a section. When the rows of a Timeframe range failed to load, it can ask for them again. The
// Try again button goes away once the rows load, so focus moves to the heading of its section, which stays.
function SectionErrorState() {
  const dispatch = useDispatch();
  const rangeFailed = useSelector(state => state.courses.status === 'error' && isRange(state.query.timeframe));
  const retry = (event) => {
    const heading = sectionHeading(event.currentTarget);
    dispatch(coursesRetried());
    if (heading) {
      heading.focus();
    }
  };
  return <ErrorState onRetry={rangeFailed ? retry : undefined} />;
}

// The layout: the Performance summary and the Courses sections. Each section is wrapped in its own boundary, so
// one that fails shows an error state while the others keep working. A boundary is reset when the status of the
// course data changes (another Timeframe, All Time again, or Try again), so a section recovers with its data.
function PageLayout({
  onSectionError, onTooltipShown, controls, results,
}) {
  const status = useSelector(selectStatus);
  const guard = (name, section) => (
    <SectionBoundary name={name} fallback={SectionErrorState} onError={onSectionError} resetKey={status}>
      {section}
    </SectionBoundary>
  );

  return (
    <>
      <section className="insights-page-section" aria-labelledby="performance-summary-heading">
        <h2 id="performance-summary-heading" className="insights-section-heading" tabIndex={-1}>Performance summary</h2>
        {guard('course-list-summary', <SummarySection onTooltipShown={onTooltipShown} />)}
      </section>
      <section className="insights-page-section" aria-labelledby="courses-heading">
        <h2 id="courses-heading" className="insights-section-heading" tabIndex={-1}>Courses</h2>
        {guard('course-list-controls', <ControlsSection {...controls} />)}
        {guard('course-list-results', <ResultsSection {...results} />)}
      </section>
    </>
  );
}

PageLayout.propTypes = {
  onSectionError: PropTypes.func,
  onTooltipShown: PropTypes.func,
  controls: PropTypes.shape(ControlsSection.propTypes),
  results: PropTypes.shape(ResultsSection.propTypes),
};

PageLayout.defaultProps = {
  onSectionError: () => {},
  onTooltipShown: () => {},
  controls: {},
  results: {},
};

/**
 * The course list page. The layout is wrapped in a boundary too, so a failure of the layout itself shows the error
 * state instead of leaving the spinner on screen. onSectionError(name, error) is where failures are reported,
 * and onTooltipShown(label) where the showing of a summary card's tooltip is. controls and results are the props of
 * the ControlsSection and the ResultsSection.
 */
export default function CourseListPage({
  onSectionError, onTooltipShown, controls, results,
}) {
  return (
    <SectionBoundary name="course-list" fallback={ErrorState} onError={onSectionError}>
      <PageLayout
        onSectionError={onSectionError}
        onTooltipShown={onTooltipShown}
        controls={controls}
        results={results}
      />
    </SectionBoundary>
  );
}

CourseListPage.propTypes = {
  onSectionError: PropTypes.func,
  onTooltipShown: PropTypes.func,
  controls: PropTypes.shape(ControlsSection.propTypes),
  results: PropTypes.shape(ResultsSection.propTypes),
};

CourseListPage.defaultProps = {
  onSectionError: () => {},
  onTooltipShown: () => {},
  controls: {},
  results: {},
};
