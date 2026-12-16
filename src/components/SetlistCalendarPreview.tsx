import { useState } from 'react'
import {
  setlistSongId,
  setlistToday,
  type CustomSetlist,
  type CalendarSetlistEditor,
} from '../../shared/custom-setlists'
import { publicRepertoire } from '../data/public-repertoire'
import { SetlistCalendar } from './SetlistCalendar'
import { StudyDialog } from './StudyDialog'
import { CustomSetlists } from './CustomSetlists'

function exampleDate(offset: number) {
  const date = new Date(setlistToday() + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

const examples: CustomSetlist[] = [
  {
    id: 'ensaio',
    title: 'Ensaio do repertório',
    type: 'event',
    eventDate: exampleDate(0),
    songs: [],
  },
  {
    id: 'casamento',
    title: 'Cerimônia de casamento',
    type: 'wedding',
    eventDate: exampleDate(4),
    songs: [],
  },
  {
    id: 'show',
    title: 'Apresentação no restaurante',
    type: 'restaurant',
    eventDate: exampleDate(8),
    songs: [],
  },
]

const sampleSongs = publicRepertoire.slice(0, 30).map(([title, artist, style]) => {
  const song = { title, artist, instrument: 'violin' }
  return { ...song, style, id: setlistSongId(song) }
})

export function SetlistCalendarPreview() {
  const [entries, setEntries] = useState(examples)
  const [editor, setEditor] = useState<CalendarSetlistEditor>()
  const [calendarDate, setCalendarDate] = useState<string>()
  const [selected, setSelected] = useState<CustomSetlist | null>(null)
  const [showSetlists, setShowSetlists] = useState(false)
  const dialogTitle = editor?.event ? 'Editar evento' : 'Adicionar evento'

  return (
    <main className="checkout-page member-page member-page-authenticated">
      <div className="checkout-status-card member-library">
        <h1>Prévia do calendário</h1>
        <p>Use os eventos de exemplo para experimentar a agenda.</p>
        <SetlistCalendar
          key={calendarDate}
          initialDate={calendarDate}
          previewEntries={entries}
          onAdd={(date) => setEditor({ date, mode: 'details' })}
          onEdit={(event, mode) => {
            if (event.eventDate) setEditor({ date: event.eventDate, event, mode })
          }}
          onPreviewDelete={(id) => {
            setEntries((current) => current.filter((item) => item.id !== id))
            setSelected((current) => (current?.id === id ? null : current))
          }}
          onManage={() => setShowSetlists((current) => !current)}
          onOpen={(id) => setSelected(entries.find((item) => item.id === id) ?? null)}
        />
        {editor && editor.mode !== 'details' && (
          <CustomSetlists
            songs={sampleSongs}
            token=""
            calendar={editor}
            onOpenSong={() => {}}
            onCalendarReturn={(date) => {
              if (editor.mode === 'reschedule') setCalendarDate(date)
              setEditor(undefined)
            }}
            onPreviewSave={(saved) => {
              setEntries((current) => current.map((item) => (item.id === saved.id ? saved : item)))
              setSelected((current) => (current?.id === saved.id ? saved : current))
            }}
          />
        )}
        {editor?.mode === 'details' && (
          <StudyDialog
            title={dialogTitle}
            label={dialogTitle}
            closeLabel="Fechar formulário do evento"
            className="setlist-calendar-dialog setlist-calendar-day-dialog setlist-calendar-preview-dialog"
            onClose={() => setEditor(undefined)}
          >
            <header className="setlist-calendar-form-heading">
              <h2>{dialogTitle}</h2>
            </header>
            <form
              className="setlist-calendar-preview-form"
              onSubmit={(event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                const original = editor.event
                const title = String(form.get('title') ?? '').trim()
                const eventDate = String(form.get('date') ?? '')
                if (!title || !eventDate) return
                const updated: CustomSetlist = {
                  id: original?.id ?? crypto.randomUUID(),
                  title,
                  type: original?.type ?? 'event',
                  eventDate,
                  songs: original?.songs ?? [],
                }
                setEntries((current) =>
                  original
                    ? current.map((item) => (item.id === original.id ? updated : item))
                    : [...current, updated],
                )
                setSelected((current) => (current?.id === updated.id ? updated : current))
                setEditor(undefined)
              }}
            >
              <label htmlFor="preview-event-title">Nome do evento</label>
              <input
                id="preview-event-title"
                name="title"
                defaultValue={editor.event?.title}
                required
                maxLength={100}
              />
              <label htmlFor="preview-event-date">Data do evento</label>
              <input
                id="preview-event-date"
                name="date"
                type="date"
                defaultValue={editor.date}
                required
              />
              <div className="setlist-calendar-event-actions">
                <button className="repertoire-action setlist-calendar-add" type="submit">
                  Salvar evento
                </button>
                <button
                  className="repertoire-action"
                  type="button"
                  onClick={() => setEditor(undefined)}
                >
                  Cancelar
                </button>
              </div>
            </form>
          </StudyDialog>
        )}
        {selected && <p role="status">Setlist selecionado: {selected.title}</p>}
        {showSetlists && (
          <ul aria-label="Setlists de exemplo">
            {entries.map((item) => (
              <li key={item.id}>{item.title}</li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
