import { useRef, useState } from 'react';
import PropTypes from 'prop-types';

import FilterDropdown from 'course-list/react/components/controls/FilterDropdown';
import MenuOption from 'course-list/react/components/controls/MenuOption';
import SearchBox from 'course-list/react/components/controls/SearchBox';

// A long list shows this many options when the menu opens, and this many more each time it is scrolled to the end
// (LP-1623), so all of a list of thousands can be browsed without drawing it all at once. Typing narrows it down.
const PAGE_SIZE = 50;
// How close to the end of the options, in pixels, a scroll shows the next ones.
const LOAD_MORE_DISTANCE = 40;

/**
 * A button that opens a menu of checkboxes: the sample for every multiple-choice filter, and the Columns menu.
 * onChange is called with the new list of selected values. The button shows how many values are selected, unless
 * showCount is false; icon is an optional icon component before the label. searchLabel puts a search box with that
 * placeholder at the top of the menu, which lists the options whose label has the text (ignoring case); it is emptied
 * when the menu closes. A list longer than PAGE_SIZE shows more options as it is scrolled.
 */
export default function CheckboxDropdown({
  id, label, options, selected, onChange, icon, showCount, searchLabel,
}) {
  const [search, setSearch] = useState('');
  // How many options a long list shows: PAGE_SIZE more each time it is scrolled to the end, back to PAGE_SIZE when the
  // search changes or the menu closes.
  const [limit, setLimit] = useState(PAGE_SIZE);
  const optionsRef = useRef(null);
  // The options selected when the menu opened: the ones a long list puts first. Ticking one while it's open doesn't
  // move it, so the next click lands where the user aims. While the menu is closed they are the current selection,
  // so the list is already in its order when it opens.
  const [openSelection, setOpenSelection] = useState(null);
  const pinned = openSelection || selected;
  const isSelected = option => selected.indexOf(option.value) !== -1;
  const isPinned = option => pinned.indexOf(option.value) !== -1;
  // A selected value the options no longer have (the data changed) stays listed, as is, so it can be unticked.
  const known = options.map(option => option.value);
  const listed = options.concat(selected.filter(value => known.indexOf(value) === -1)
    .map(value => ({ value, label: value })));
  // The new selection is kept in the order of the list, so the analytics value does not depend on the clicks.
  const toggle = (value, checked) => onChange(
    listed.map(option => option.value)
      .filter(item => (item === value ? checked : selected.indexOf(item) !== -1)),
  );
  const text = search.trim().toLowerCase();
  const matching = searchLabel
    ? listed.filter(option => option.label.toLowerCase().indexOf(text) !== -1)
    : listed;
  // A long list puts the options selected when the menu opened first, so the cut at limit never hides one. It keeps
  // that order once every option is listed, so the selected options don't jump down when the last page comes.
  const shown = matching.length > PAGE_SIZE
    ? matching.filter(isPinned)
      .concat(matching.filter(option => !isPinned(option)))
      .slice(0, Math.max(limit, pinned.length))
    : matching;
  // Shows the next PAGE_SIZE options once the list is scrolled near its end. The new limit is worked out from what is
  // shown, so the several scroll events of one gesture add one page, not one each. A closed menu is hidden, so it
  // measures 0 high and would seem scrolled to its end: the scroll event of going back to the top as it closes comes
  // then, and is ignored.
  const showMore = (event) => {
    const box = event.currentTarget;
    if (shown.length < matching.length && box.clientHeight > 0
      && box.scrollTop + box.clientHeight >= box.scrollHeight - LOAD_MORE_DISTANCE) {
      setLimit(shown.length + PAGE_SIZE);
    }
  };
  // Back to the top of the list. The menu stays in the page while it is closed, so without this it would open again
  // scrolled to where it was, at the end of a list now cut back to PAGE_SIZE, and show the next page at once.
  const scrollToTop = () => {
    if (optionsRef.current) {
      optionsRef.current.scrollTop = 0;
    }
  };
  const searchChanged = (value) => {
    setSearch(value);
    setLimit(PAGE_SIZE);
    // The matches start from the top, not where the previous list was scrolled to.
    scrollToTop();
  };

  return (
    <FilterDropdown
      id={id}
      label={showCount && selected.length ? `${label} (${selected.length})` : label}
      icon={icon}
      menuClassName={searchLabel ? 'insights-checkbox-menu-searchable' : ''}
      onToggle={(isOpen) => {
        if (isOpen) {
          setOpenSelection(selected);
        } else {
          setOpenSelection(null);
          searchChanged('');
        }
      }}
    >
      {searchLabel && (
        <SearchBox
          value={search}
          onChange={searchChanged}
          label={searchLabel}
          clearable={false}
          landmark={false}
          className="insights-checkbox-menu-search"
        />
      )}
      {/* The options scroll under the search box, which stays in view, and show more as they reach the end. */}
      <div className="insights-checkbox-menu-options" ref={optionsRef} onScroll={showMore}>
        {shown.map(option => (
          <MenuOption
            key={option.value}
            label={option.label}
            checked={isSelected(option)}
            onChange={event => toggle(option.value, event.target.checked)}
          />
        ))}
        {searchLabel && !shown.length && <div className="insights-menu-note">No matches</div>}
        {shown.length < matching.length && (
          <div className="insights-menu-note">{`Showing ${shown.length} of ${matching.length}`}</div>
        )}
      </div>
    </FilterDropdown>
  );
}

CheckboxDropdown.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    value: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  selected: PropTypes.arrayOf(PropTypes.string).isRequired,
  onChange: PropTypes.func.isRequired,
  icon: PropTypes.elementType,
  showCount: PropTypes.bool,
  searchLabel: PropTypes.string,
};

CheckboxDropdown.defaultProps = {
  icon: null,
  showCount: true,
  searchLabel: '',
};
