import { useEffect, useState } from 'react'
import {
  CalendarDays,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ListMusic,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import {
  setlistToday,
  type CustomSetlist,
  type CalendarSetlistEditor,
} from '../../shared/custom-setlists'
import { api, LIBRARY_REQUEST_TIMEOUT_MS } from '../lib/api'
import { englishSite } from '../lib/site-language'
import { StudyDialog } from './StudyDialog'
import { calendarDayFormat, calendarMonthFormat, SetlistCalendarGrid } from './SetlistCalendarGrid'
import '../styles/setlist-calendar.css'

const locale = englishSite ? 'en-US' : 'pt-BR'
const agendaDateFormat = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const agendaWeekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
export function SetlistCalendar({
  token,
  previewEntries,
  initialDate,
  onAdd,
  onEdit,
  onPreviewDelete,
  onManage,
  onOpen,
}: {
  token?: string
  previewEntries?: CustomSetlist[]
  initialDate?: string
  onAdd?: (date: string) => void
  onEdit: (event: CustomSetlist, mode: CalendarSetlistEditor['mode']) => void
  onPreviewDelete?: (id: string) => void
  onManage: () => void
  onOpen: (id: string) => void
}) {
  const today = setlistToday()
  const [pendingDelete, setPendingDelete] = useState<CustomSetlist>()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [dayOpen, setDayOpen] = useState(false)
  const [selected, setSelected] = useState(initialDate ?? today)
  const [month, setMonth] = useState(
    () => new Date((initialDate ?? today).slice(0, 7) + '-01T00:00:00Z'),
  )
  const [entries, setEntries] = useState<CustomSetlist[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    previewEntries ? 'ready' : 'loading',
  )
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (previewEntries || !token) return
    const controller = new AbortController()
    api<{ setlists: CustomSetlist[] }>(
      '/library/setlists',
      { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then(({ setlists }) => {
        if (controller.signal.aborted) return
        setEntries(setlists)
        setStatus('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [token, retry, previewEntries])

  const events = new Map<string, CustomSetlist[]>()
  for (const item of previewEntries ?? entries) {
    if (!item.eventDate || (item.type ?? 'personal') === 'personal') continue
    const day = events.get(item.eventDate) ?? []
    day.push(item)
    events.set(item.eventDate, day)
  }

  const year = month.getUTCFullYear()
  const monthIndex = month.getUTCMonth()
  const selectedEvents = events.get(selected) ?? []
  const selectedDate = new Date(selected + 'T00:00:00Z')
  const selectedLabel = calendarDayFormat.format(selectedDate)
  const dayEvents =
    status === 'loading' ? (
      <p role="status">Carregando eventos…</p>
    ) : status === 'error' ? (
      <p>Não foi possível carregar os eventos.</p>
    ) : selectedEvents.length ? (
      <ul>
        {selectedEvents.map((item) => (
          <li key={item.id} className={dayOpen ? 'setlist-calendar-event' : undefined}>
            <button
              type="button"
              className={dayOpen ? 'setlist-calendar-event-title' : 'repertoire-action'}
              onClick={() => {
                setDayOpen(false)
                onOpen(item.id)
              }}
            >
              {item.title}
            </button>
            {dayOpen && (
              <div className="setlist-calendar-event-actions">
                <button
                  type="button"
                  className="repertoire-action"
                  disabled={deleting}
                  onClick={() => {
                    setDayOpen(false)
                    onEdit(item, 'details')
                  }}
                >
                  <Pencil size={15} aria-hidden="true" /> Editar
                </button>
                <button
                  type="button"
                  className="repertoire-action"
                  disabled={deleting}
                  onClick={() => {
                    setDayOpen(false)
                    onEdit(item, 'reschedule')
                  }}
                >
                  <CalendarClock size={15} aria-hidden="true" /> Reagendar
                </button>
                <button
                  type="button"
                  className="repertoire-action"
                  disabled={deleting}
                  onClick={() => {
                    setDayOpen(false)
                    onEdit(item, 'songs')
                  }}
                >
                  <ListMusic size={16} aria-hidden="true" />{' '}
                  {item.songs.length ? 'Editar setlist' : 'Montar setlist'}
                </button>
                <button
                  type="button"
                  className="repertoire-action setlist-calendar-delete"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteError('')
                    setPendingDelete(item)
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" /> Excluir
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <p>Nenhum setlist agendado para este dia.</p>
    )

  async function deleteEvent(item: CustomSetlist) {
    setDeleting(true)
    setDeleteError('')
    try {
      if (onPreviewDelete) {
        onPreviewDelete(item.id)
      } else {
        await api(
          `/library/setlists/${encodeURIComponent(item.id)}`,
          { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
          LIBRARY_REQUEST_TIMEOUT_MS,
        )
        setEntries((current) => current.filter((entry) => entry.id !== item.id))
      }
      setPendingDelete(undefined)
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Não foi possível excluir o evento.')
    } finally {
      setDeleting(false)
    }
  }

  function selectMonth(next: Date) {
    const date = next.toISOString().slice(0, 10)
    setMonth(next)
    setSelected(today.startsWith(date.slice(0, 7)) ? today : date)
  }

  return (
    <section className="setlist-calendar" aria-labelledby="setlist-calendar-heading">
      <header className="setlist-calendar-header">
        <h2 id="setlist-calendar-heading">Calendário de setlists</h2>
        <div className="setlist-calendar-actions">
          {onAdd && (
            <button
              type="button"
              className="repertoire-action setlist-calendar-add"
              aria-haspopup="dialog"
              onClick={() => onAdd(selected)}
            >
              <Plus size={20} aria-hidden="true" /> Adicionar evento
            </button>
          )}
          <button type="button" className="repertoire-action" onClick={onManage}>
            Meus setlists
          </button>
        </div>
      </header>
      <div className="setlist-calendar-header">
        <h3 aria-live="polite">{calendarMonthFormat.format(month)}</h3>
        <div className="setlist-calendar-controls">
          <button
            type="button"
            className="repertoire-action"
            aria-label="Mês anterior"
            onClick={() => selectMonth(new Date(Date.UTC(year, monthIndex - 1, 1)))}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            className="repertoire-action"
            onClick={() => selectMonth(new Date(today.slice(0, 7) + '-01T00:00:00Z'))}
          >
            Hoje
          </button>
          <button
            type="button"
            className="repertoire-action"
            aria-label="Próximo mês"
            onClick={() => selectMonth(new Date(Date.UTC(year, monthIndex + 1, 1)))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      {status === 'loading' && <p role="status">Carregando eventos…</p>}
      {status === 'error' && (
        <p role="alert">
          Não foi possível carregar os eventos.{' '}
          <button
            type="button"
            className="repertoire-action"
            onClick={() => {
              setStatus('loading')
              setRetry((current) => current + 1)
            }}
          >
            Tentar novamente
          </button>
        </p>
      )}
      <SetlistCalendarGrid
        month={month}
        selected={selected}
        today={today}
        opensDialog
        onSelect={(day, key) => {
          if (day.getUTCMonth() !== monthIndex) {
            setMonth(new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1)))
          }
          setSelected(key)
          setDayOpen(true)
        }}
        renderEvents={(key) => {
          const items = events.get(key)
          if (!items?.length) return null
          return (
            <span className="setlist-calendar-marker">
              <span>{items[0].title}</span>
              {items.length > 1 && <small>+{items.length - 1}</small>}
            </span>
          )
        }}
      />
      {dayOpen ? (
        <StudyDialog
          title={selectedLabel}
          label={selectedLabel}
          closeLabel="Fechar agenda do dia"
          className="setlist-calendar-dialog setlist-calendar-day-dialog setlist-calendar-agenda-dialog"
          onClose={() => {
            if (deleting) return
            if (pendingDelete) {
              setPendingDelete(undefined)
              return
            }
            setDayOpen(false)
          }}
        >
          <header className="setlist-calendar-agenda-heading">
            <p>{agendaWeekdayFormat.format(selectedDate)}</p>
            <h3>{agendaDateFormat.format(selectedDate)}</h3>
          </header>
          <div className="setlist-calendar-agenda">
            {pendingDelete ? (
              <div
                className="setlist-calendar-confirm"
                role="group"
                aria-label="Confirmar exclusão"
              >
                <p>Excluir “{pendingDelete.title}” e o setlist deste evento?</p>
                {deleteError && <p role="alert">{deleteError}</p>}
                <div className="setlist-calendar-event-actions">
                  <button
                    type="button"
                    className="repertoire-action setlist-calendar-delete"
                    disabled={deleting}
                    onClick={() => void deleteEvent(pendingDelete)}
                  >
                    {deleting ? 'Excluindo…' : 'Confirmar exclusão'}
                  </button>
                  <button
                    type="button"
                    className="repertoire-action"
                    disabled={deleting}
                    onClick={() => setPendingDelete(undefined)}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : status === 'ready' && !selectedEvents.length ? (
              <div className="setlist-calendar-empty">
                <CalendarDays size={19} aria-hidden="true" />
                <p>Nenhum evento agendado</p>
              </div>
            ) : (
              dayEvents
            )}
          </div>
          {onAdd && !pendingDelete && (
            <footer className="setlist-calendar-agenda-footer">
              <button
                type="button"
                className="repertoire-action setlist-calendar-add"
                onClick={() => {
                  setDayOpen(false)
                  onAdd(selected)
                }}
              >
                <Plus size={18} aria-hidden="true" /> Adicionar evento
              </button>
            </footer>
          )}
        </StudyDialog>
      ) : (
        status === 'ready' && (
          <div className="setlist-calendar-agenda">
            <h3>{selectedLabel}</h3>
            {dayEvents}
          </div>
        )
      )}
    </section>
  )
}
