import PropTypes from 'prop-types';
import { useSelector } from 'react-redux';

import SummaryCard from 'course-list/react/components/SummaryCard';
import { selectStatus } from 'course-list/react/state/courses-slice';
import { selectSummaryMetrics } from 'course-list/react/state/selectors';
import { selectSummaryText } from 'course-list/react/state/summary-slice';

/**
 * The cards of the Performance summary: one for each entry of the metrics registry (registries/metrics.js), with
 * the number computed from the course rows (null, shown as "--", for a pending card without data) and the label and
 * tooltip from the page data. While the course rows load (another Timeframe), the cards show a spinner, not the numbers
 * of the rows still stored. It throws, so that its
 * boundary shows the error state, when the course data is malformed or the text of a card is missing: it never shows
 * a made-up number or a card without a label.
 */
export default function SummarySection({ onTooltipShown }) {
  const metrics = useSelector(selectSummaryMetrics);
  const text = useSelector(selectSummaryText);
  const status = useSelector(selectStatus);
  if (status === 'error') {
    throw new Error('Course data is not valid.');
  }

  // A grid (insights-theme.css): all the cards in one row on a wide screen, three on a medium one, one on a phone, all
  // as tall as the tallest. The count lets the wide row hold five cards when a pending card is hidden.
  return (
    <div className="insights-summary-cards" style={{ '--insights-summary-count': metrics.length }}>
      {metrics.map(({ id, textKey, value }) => {
        const { label, tooltip } = text[textKey] || {};
        if (typeof label !== 'string' || typeof tooltip !== 'string') {
          // The server sent no text for this card. Throwing lets this section's boundary show the error state
          // instead of a card without a label. The message is fixed and contains no data.
          throw new Error('Summary text is not available.');
        }
        return (
          <div key={id} className="insights-summary-col">
            <SummaryCard
              value={value}
              label={label}
              tooltip={tooltip}
              tooltipId={`summary-tooltip-${id}`}
              onTooltipShown={onTooltipShown}
              loading={status === 'loading'}
            />
          </div>
        );
      })}
    </div>
  );
}

SummarySection.propTypes = {
  // Called with a card's label when its tooltip is shown, for analytics.
  onTooltipShown: PropTypes.func,
};

SummarySection.defaultProps = {
  onTooltipShown: () => {},
};
