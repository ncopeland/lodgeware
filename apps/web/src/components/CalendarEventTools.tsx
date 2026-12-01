"use client";

import { addPublicEvent, removePublicEvent, savePublicEvent } from "@/lib/site-actions";

export type CalendarEventEdit = {
  id: string;
  title: string;
  description: string;
  kind: string;
  startsAt: string;
  location: string;
};

function confirmRemove(title: string) {
  return window.confirm(`Delete “${title}” from the public calendar? This takes effect immediately.`);
}

export function CalendarEventTools({ event }: { event: CalendarEventEdit }) {
  return (
    <details className="calendar-edit">
      <summary>Edit event</summary>
      <form className="stack" action={savePublicEvent}>
        <input type="hidden" name="id" value={event.id} />
        <input type="hidden" name="isPublic" value="on" />
        <label>
          Title
          <input name="title" required defaultValue={event.title} />
        </label>
        <label>
          Text
          <textarea name="description" rows={3} defaultValue={event.description} />
        </label>
        <label>
          When
          <input name="startsAt" type="datetime-local" required defaultValue={event.startsAt} />
        </label>
        <label>
          Kind
          <input name="kind" defaultValue={event.kind} />
        </label>
        <label>
          Location
          <input name="location" defaultValue={event.location} />
        </label>
        <button type="submit">Save event</button>
      </form>
      <form
        action={removePublicEvent}
        onSubmit={(e) => {
          if (!confirmRemove(event.title)) e.preventDefault();
        }}
      >
        <input type="hidden" name="id" value={event.id} />
        <button type="submit" className="builder-cancel">
          Delete event
        </button>
      </form>
    </details>
  );
}

export function CalendarAddEvent() {
  return (
    <details className="calendar-edit">
      <summary>Add event</summary>
      <form className="stack" action={addPublicEvent}>
        <input type="hidden" name="isPublic" value="on" />
        <label>
          Title
          <input name="title" required />
        </label>
        <label>
          Text
          <textarea name="description" rows={3} />
        </label>
        <label>
          When
          <input name="startsAt" type="datetime-local" required />
        </label>
        <label>
          Kind
          <input name="kind" defaultValue="special" />
        </label>
        <label>
          Location
          <input name="location" />
        </label>
        <button
          type="submit"
          onClick={(e) => {
            if (!window.confirm("Add this event to the public calendar now?")) e.preventDefault();
          }}
        >
          Add event
        </button>
      </form>
    </details>
  );
}
