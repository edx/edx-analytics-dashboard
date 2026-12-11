import { Component } from 'react';
import PropTypes from 'prop-types';

/**
 * Shows `fallback` in place of its children when one of them throws while rendering, so a failing section
 * doesn't take the rest of the page down. It doesn't report anything itself: the page passes `onError(name, error)`.
 * When `resetKey` changes (for example the status of the course data, after another Timeframe or a retry), the
 * children are rendered again, so a section recovers once its data does.
 */
export default class SectionBoundary extends Component {
  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) {
      return { failed: false, resetKey: props.resetKey };
    }
    return null;
  }

  constructor(props) {
    super(props);
    this.state = { failed: false, resetKey: props.resetKey };
  }

  componentDidCatch(error) {
    this.props.onError(this.props.name, error);
  }

  render() {
    const { fallback: Fallback, children } = this.props;
    return this.state.failed ? <Fallback /> : children;
  }
}

SectionBoundary.propTypes = {
  children: PropTypes.node.isRequired,
  fallback: PropTypes.elementType.isRequired,
  // Names the section, for the error report.
  name: PropTypes.string.isRequired,
  onError: PropTypes.func,
  // A change of this value clears the fallback and renders the children again.
  resetKey: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
};

SectionBoundary.defaultProps = {
  onError: () => {},
  resetKey: undefined,
};
