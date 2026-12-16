import type { ReactNode } from 'react'
import { englishSite } from '../lib/site-language'

const locale = englishSite ? 'en-US' : 'pt-BR'
export const calendarMonthFormat = new Intl.DateTimeFormat(locale, {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
export const calendarDayFormat = new Intl.DateTimeFormat(locale, {
  dateStyle: 'full',
  timeZone: 'UTC',
})
const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
const weekdays = Array.from({ length: 7 }, (_, day) =>
  weekdayFormat.format(new Date(Date.UTC(2026, 0, 4 + day))),
)

export function SetlistCalendarGrid({
  month,
  selected,
  today,
  onSelect,
  opensDialog,
  renderEvents,
}: {
  month: Date
  selected: string | null
  today: string
  onSelect: (date: Date, key: string) => void
  opensDialog?: boolean
  renderEvents?: (key: string) => ReactNode
}) {
  const year = month.getUTCFullYear()
  const monthIndex = month.getUTCMonth()
  const leadingDays = month.getUTCDay()
  const monthDays = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
  const cellCount = Math.ceil((leadingDays + monthDays) / 7) * 7

  return (
    <div className="setlist-calendar-grid">
      {weekdays.map((day) => (
        <span className="setlist-calendar-weekday" key={day}>
          {day}
        </span>
      ))}
      {Array.from({ length: cellCount }, (_, index) => {
        const day = new Date(Date.UTC(year, monthIndex, index - leadingDays + 1))
        const key = day.toISOString().slice(0, 10)
        return (
          <button
            key={key}
            type="button"
            className="setlist-calendar-day"
            aria-label={calendarDayFormat.format(day)}
            aria-pressed={selected === key}
            aria-haspopup={opensDialog ? 'dialog' : undefined}
            aria-current={today === key ? 'date' : undefined}
            data-outside-month={day.getUTCMonth() !== monthIndex || undefined}
            onClick={() => onSelect(day, key)}
          >
            <span className="setlist-calendar-number">{day.getUTCDate()}</span>
            {renderEvents?.(key)}
          </button>
        )
      })}
    </div>
  )
}
