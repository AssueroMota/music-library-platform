import { useId, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { setlistToday } from '../../shared/custom-setlists'
import { calendarDayFormat, calendarMonthFormat, SetlistCalendarGrid } from './SetlistCalendarGrid'

export function SetlistCalendarDatePicker({
  value,
  onChange,
}: {
  value: string | null
  onChange: (date: string) => void
}) {
  const titleId = useId()
  const today = setlistToday()
  const [month, setMonth] = useState(() => new Date((value ?? today).slice(0, 7) + '-01T00:00:00Z'))

  function moveMonth(offset: number) {
    setMonth(
      (current) => new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + offset, 1)),
    )
  }

  return (
    <section className="setlist-calendar-date-picker" aria-labelledby={titleId}>
      <div className="setlist-calendar-date-selection">
        <strong id={titleId}>Nova data</strong>
        {value && (
          <span aria-live="polite">{calendarDayFormat.format(new Date(value + 'T00:00:00Z'))}</span>
        )}
      </div>
      <div className="setlist-calendar-header">
        <h3 aria-live="polite">{calendarMonthFormat.format(month)}</h3>
        <div className="setlist-calendar-controls">
          <button
            type="button"
            className="repertoire-action"
            aria-label="Mês anterior"
            onClick={() => moveMonth(-1)}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="repertoire-action"
            aria-label="Próximo mês"
            onClick={() => moveMonth(1)}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      <SetlistCalendarGrid
        month={month}
        selected={value}
        today={today}
        onSelect={(day, key) => {
          if (day.getUTCMonth() !== month.getUTCMonth()) {
            setMonth(new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)))
          }
          onChange(key)
        }}
      />
    </section>
  )
}
