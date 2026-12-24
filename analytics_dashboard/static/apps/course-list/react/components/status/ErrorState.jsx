import PropTypes from 'prop-types';
import { Button } from '@openedx/paragon';

/**
 * Shown in place of a section that failed to render. The markup is that of Insights' error alert
 * (templates/section_error.html and components/alert), so it looks like every other error on the site.
 * With `onRetry` (the rows of a Timeframe range failed to load), it has a Try again button that calls it.
 */
export default function ErrorState({ onRetry }) {
  return (
    <div className="alert alert-error" role="alert">
      <span className="icon alert-icon fa fa-warning" aria-hidden="true" />
      <div className="alert-message">
        <h3 className="alert-title">We are unable to load this section.</h3>
        {onRetry ? (
          <p className="alert-copy-with-title">
            <Button variant="link" size="inline" className="insights-error-retry" onClick={onRetry}>Try again</Button>
            {' '}or reload the page.
          </p>
        ) : (
          <p className="alert-copy-with-title">Reload the page to try again.</p>
        )}
      </div>
    </div>
  );
}

ErrorState.propTypes = {
  onRetry: PropTypes.func,
};

ErrorState.defaultProps = {
  onRetry: undefined,
};
