import { DAYS, MODES } from "../constants.js";

/** Search box and filters. It is a controlled form: the page owns the values. */
export default function FilterBar({ filters, courses, remember, hasFilters, onChange, onRemember, onClear }) {
  const update = (name) => (event) => onChange({ ...filters, [name]: event.target.value });

  return (
    <form className="filters" role="search" aria-label="Find a study group" onSubmit={(event) => event.preventDefault()}>
      <div className="field field-search">
        <label htmlFor="search">Search</label>
        <input type="search" id="search" value={filters.search} onChange={update("search")} placeholder="Course or title, e.g. revision" autoComplete="off" maxLength={60} />
      </div>

      <div className="field">
        <label htmlFor="filter-course">Course</label>
        <select id="filter-course" value={filters.course} onChange={update("course")}>
          <option value="">All courses</option>
          {courses.map((course) => <option key={course} value={course}>{course}</option>)}
        </select>
      </div>

      <div className="field">
        <label htmlFor="filter-day">Day</label>
        <select id="filter-day" value={filters.day} onChange={update("day")}>
          <option value="">Any day</option>
          {DAYS.map((day) => <option key={day} value={day}>{day}</option>)}
        </select>
      </div>

      <div className="field">
        <label htmlFor="filter-mode">Mode</label>
        <select id="filter-mode" value={filters.mode} onChange={update("mode")}>
          <option value="">Any mode</option>
          {MODES.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
        </select>
      </div>

      {hasFilters && <button type="button" className="button-text" onClick={onClear}>Clear filters</button>}

      <label className="remember" htmlFor="remember">
        <input type="checkbox" id="remember" checked={remember} onChange={(event) => onRemember(event.target.checked)} />
        Remember my course, day and mode filters on this device
      </label>
    </form>
  );
}
