import { useEffect, useRef, useState } from "react";
import { ApiError } from "../api.js";
import { DAYS, DURATIONS, MAX_CAPACITY, MIN_CAPACITY, MODES } from "../constants.js";
import Field from "./Field.jsx";

const EMPTY = { course: "", title: "", day: "", time: "", duration: "60", capacity: "", mode: "", location: "" };

const toValues = (group) =>
  group
    ? { course: group.course, title: group.title, day: group.day, time: group.time, duration: String(group.duration), capacity: String(group.capacity), mode: group.mode, location: group.location }
    : EMPTY;

/**
 * Create / edit form. The browser checks the easy rules (required, lengths, ranges) first;
 * the server checks everything again, and its messages are shown next to the right field.
 */
export default function GroupForm({ group, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => toValues(group));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const formRef = useRef(null);
  const editing = Boolean(group);

  // Switching between "create" and "edit" (or to another group) starts from that group's values.
  useEffect(() => {
    setValues(toValues(group));
    setErrors({});
    setFormError("");
  }, [group]);

  const set = (name) => (event) => setValues((previous) => ({ ...previous, [name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError("");
    try {
      await onSubmit({ ...values, duration: Number(values.duration), capacity: values.capacity.trim() === "" ? "" : Number(values.capacity) });
      if (!editing) setValues(EMPTY);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const fields = error.fields ?? {};
      setErrors(fields);
      setFormError(Object.keys(fields).length > 0 ? "Please fix the highlighted fields." : error.message);
      // Move focus to the first field with a problem so keyboard and screen-reader users land on it.
      const first = Object.keys(fields).find((name) => formRef.current?.elements.namedItem(name));
      const target = first ? formRef.current.elements.namedItem(first) : null;
      (target?.length ? target[0] : target)?.focus();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="create-form" ref={formRef} onSubmit={handleSubmit} aria-labelledby="create-heading" autoComplete="off">
      <Field label="Course" error={errors.course}>
        {(aria) => <input {...aria} type="text" name="course" value={values.course} onChange={set("course")} maxLength={20} placeholder="e.g. CS 344" required />}
      </Field>

      <Field label="Group title" error={errors.title} className="wide">
        {(aria) => <input {...aria} type="text" name="title" value={values.title} onChange={set("title")} minLength={5} maxLength={60} placeholder="e.g. Midterm revision" required />}
      </Field>

      <Field label="Day" error={errors.day}>
        {(aria) => (
          <select {...aria} name="day" value={values.day} onChange={set("day")} required>
            <option value="">Choose a day</option>
            {DAYS.map((day) => <option key={day} value={day}>{day}</option>)}
          </select>
        )}
      </Field>

      <Field label="Start time" error={errors.time}>
        {(aria) => <input {...aria} type="time" name="time" value={values.time} onChange={set("time")} required />}
      </Field>

      <Field label="Length" error={errors.duration}>
        {(aria) => (
          <select {...aria} name="duration" value={values.duration} onChange={set("duration")} required>
            {DURATIONS.map(({ minutes, label }) => <option key={minutes} value={minutes}>{label}</option>)}
          </select>
        )}
      </Field>

      <Field label={`Capacity (${MIN_CAPACITY} to ${MAX_CAPACITY})`} error={errors.capacity}>
        {(aria) => <input {...aria} type="number" name="capacity" value={values.capacity} onChange={set("capacity")} min={MIN_CAPACITY} max={MAX_CAPACITY} step={1} inputMode="numeric" required />}
      </Field>

      <fieldset className="field mode-field" aria-describedby={errors.mode ? "mode-error" : undefined}>
        <legend>Mode</legend>
        <div className="radio-group">
          {MODES.map((mode, index) => (
            <label className="radio" key={mode}>
              <input type="radio" name="mode" value={mode} checked={values.mode === mode} onChange={set("mode")} required={index === 0} aria-invalid={errors.mode ? "true" : undefined} />
              {mode}
            </label>
          ))}
        </div>
        {errors.mode && <p className="field-error" id="mode-error">{errors.mode}</p>}
      </fieldset>

      <Field label="Location or meeting link" error={errors.location} className="full">
        {(aria) => <input {...aria} type="text" name="location" value={values.location} onChange={set("location")} maxLength={80} placeholder="e.g. Library, table 3" required />}
      </Field>

      {formError && <div className="message error full" role="alert"><p>{formError}</p></div>}

      <div className="form-actions full">
        <button type="submit" className="button" disabled={saving} aria-busy={saving || undefined}>
          {saving ? "Saving\u2026" : editing ? "Save changes" : "Create group"}
        </button>
        {editing && <button type="button" className="button secondary" onClick={onCancel}>Cancel editing</button>}
      </div>
    </form>
  );
}
