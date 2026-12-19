import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  FileMusic,
  GripVertical,
  ListMusic,
  Pencil,
  Plus,
  Share2,
  Trash2,
  X,
} from 'lucide-react'
import {
  MAX_SETLIST_SONGS,
  SETLIST_TYPES,
  isSetlistExpired,
  setlistToday,
  type SetlistType,
  setlistSongId,
  type CustomSetlist,
  type CalendarSetlistEditor,
  type SetlistSong,
} from '../../shared/custom-setlists'
import { api, LIBRARY_REQUEST_TIMEOUT_MS } from '../lib/api'
import { useSetlistDraft } from '../lib/use-setlist-draft'
import { artistCountsByStyle, normalizeSearch } from '../data/library'
import { localizedStyle } from '../lib/site-language'
import { allInstruments } from '../data/content'
import { LibrarySelect } from './LibrarySelect'
import { StudyDialog } from './StudyDialog'
import { ScoreShareDialog, type ScoreAttachment } from './ScoreShareDialog'
import type { MemberAsset } from '../../shared/library'
import { SetlistCalendarDatePicker } from './SetlistCalendarDatePicker'
import '../styles/custom-setlists.css'

type ScoreAsset = Pick<MemberAsset, 'id' | 'title' | 'kind' | 'format'>
type AvailableSong = SetlistSong & {
  id: string
  style?: string
  assets?: readonly ScoreAsset[]
}

function isScoreAttachment(asset: ScoreAsset): asset is ScoreAsset & ScoreAttachment {
  return asset.kind === 'score' && (asset.format === 'pdf' || asset.format === 'png')
}

function songDescription(song: SetlistSong) {
  return [
    song.artist,
    allInstruments.find((item) => item.id === song.instrument)?.name ?? song.instrument,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function CustomSetlists({
  songs,
  token,
  onOpenSong,
  initialSetlistId = null,
  calendar,
  onCalendarReturn,
  onPreviewSave,
  previewSetlists,
}: {
  songs: AvailableSong[]
  token: string
  onOpenSong: (id: string) => void
  initialSetlistId?: string | null
  calendar?: CalendarSetlistEditor
  onCalendarReturn?: (date: string) => void
  onPreviewSave?: (event: CustomSetlist) => void
  previewSetlists?: CustomSetlist[]
}) {
  const preview = Boolean(onPreviewSave || previewSetlists)
  const [setlists, setSetlists] = useState<CustomSetlist[]>(previewSetlists ?? [])
  const [loading, setLoading] = useState(!preview)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const [activeId, setActiveId] = useState(initialSetlistId)
  const editor = useSetlistDraft(
    token,
    (saved) => {
      if (onPreviewSave) onPreviewSave(saved)
      else setSetlists((items) => [saved, ...items.filter((item) => item.id !== saved.id)])
    },
    calendar,
    preview,
  )
  const { draft, change: setDraft } = editor
  const [today, setToday] = useState(setlistToday)
  const [filter, setFilter] = useState('active')
  const [listSearch, setListSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [sort, setSort] = useState('date-asc')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const editing = Boolean(draft)
  const [search, setSearch] = useState('')
  const [songStyle, setSongStyle] = useState('')
  const [songArtist, setSongArtist] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [shareScore, setShareScore] = useState<{ title: string; files: ScoreAttachment[] } | null>(
    null,
  )
  const [drag, setDrag] = useState<{
    pointerId: number
    from: number
    over: number
    x: number
    y: number
    offsetX: number
    offsetY: number
    width: number
    overlayRoot: HTMLElement
  } | null>(null)
  const draggedSong = drag && draft?.songs[drag.from]
  const heading = useRef<HTMLHeadingElement>(null)
  const available = useMemo(() => new Map(songs.map((song) => [song.id, song])), [songs])
  const active = setlists.find((setlist) => setlist.id === activeId)
  const expired = active && isSetlistExpired(active, today)
  const existingTypes = new Set(setlists.map((item) => item.type ?? 'personal'))
  const typeOptions = Object.entries(SETLIST_TYPES).filter(([value]) =>
    existingTypes.has(value as SetlistType),
  )
  const hasReady = setlists.some(
    (item) => !isSetlistExpired(item, today) && item.status !== 'draft',
  )
  const hasDraft = setlists.some(
    (item) => !isSetlistExpired(item, today) && item.status === 'draft',
  )
  const hasExpired = setlists.some((item) => isSetlistExpired(item, today))
  const selectedType =
    typeFilter === 'all' || existingTypes.has(typeFilter as SetlistType) ? typeFilter : 'all'
  const selectedStatus =
    (filter === 'ready' && !hasReady) ||
    (filter === 'draft' && !hasDraft) ||
    (filter === 'expired' && !hasExpired)
      ? 'active'
      : filter
  const filteredSetlists = setlists
    .filter((item) => {
      const inactive = isSetlistExpired(item, today)
      const matchesStatus =
        selectedStatus === 'all' ||
        (selectedStatus === 'expired'
          ? inactive
          : !inactive &&
            (selectedStatus === 'active' ||
              (selectedStatus === 'draft' ? item.status === 'draft' : item.status !== 'draft')))
      const eventDate = (item.type ?? 'personal') === 'personal' ? null : item.eventDate
      return (
        matchesStatus &&
        (selectedType === 'all' || (item.type ?? 'personal') === selectedType) &&
        normalizeSearch(item.title || 'Setlist sem nome').includes(
          normalizeSearch(listSearch.trim()),
        ) &&
        (!dateFrom || Boolean(eventDate && eventDate >= dateFrom)) &&
        (!dateTo || Boolean(eventDate && eventDate <= dateTo))
      )
    })
    .sort((first, second) => {
      if (sort === 'recent') return 0 // The API and automatic saves already put the latest edits first.
      const byName = first.title.localeCompare(second.title, 'pt-BR', {
        sensitivity: 'base',
        numeric: true,
      })
      if (sort === 'name-asc') return byName
      if (sort === 'name-desc') return -byName
      const firstDate = (first.type ?? 'personal') === 'personal' ? null : first.eventDate
      const secondDate = (second.type ?? 'personal') === 'personal' ? null : second.eventDate
      if (!firstDate && !secondDate) return byName
      if (!firstDate) return 1
      if (!secondDate) return -1
      const byDate = firstDate.localeCompare(secondDate)
      return (sort === 'date-desc' ? -byDate : byDate) || byName
    })
  const hasListFilters = Boolean(
    listSearch ||
    selectedType !== 'all' ||
    selectedStatus !== 'active' ||
    dateFrom ||
    dateTo ||
    sort !== 'date-asc',
  )
  function clearListFilters() {
    setListSearch('')
    setTypeFilter('all')
    setFilter('active')
    setDateFrom('')
    setDateTo('')
    setSort('date-asc')
  }
  const draftIds = new Set(draft?.songs.map(setlistSongId))
  const unavailable = draft?.songs.some((song) => !available.has(setlistSongId(song)))
  const canFinalize =
    draft &&
    draft.title.trim() &&
    (draft.type !== 'personal' || draft.songs.length) &&
    !unavailable &&
    (draft.type === 'personal' || draft.eventDate)
  const songStyles = [...new Set(songs.flatMap((song) => (song.style ? [song.style] : [])))].sort()
  const songArtists = artistCountsByStyle(songs, songStyle)
  const activeSongArtist = songArtists.has(songArtist) ? songArtist : ''
  const matches = songs.filter(
    (song) =>
      (!songStyle || song.style === songStyle) &&
      (!activeSongArtist || song.artist === activeSongArtist) &&
      normalizeSearch(`${song.title} ${song.artist}`).includes(normalizeSearch(search.trim())),
  )

  useEffect(() => {
    if (preview) return
    const controller = new AbortController()
    api<{ setlists: CustomSetlist[] }>(
      '/library/setlists',
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      },
      LIBRARY_REQUEST_TIMEOUT_MS,
    )
      .then((result) => {
        if (!controller.signal.aborted) setSetlists(result.setlists)
      })
      .catch((reason: Error) => {
        if (!controller.signal.aborted) setLoadError(reason.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [token, reload, preview])

  useEffect(() => {
    if (!calendar) heading.current?.focus()
  }, [activeId, editing, calendar])

  useEffect(() => {
    const update = () => setToday(setlistToday())
    const timer = window.setInterval(update, 30000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])

  function edit(setlist?: CustomSetlist) {
    editor.edit(setlist)
    setSearch('')
    setSongStyle('')
    setSongArtist('')
    setError('')
    setNotice('')
    setConfirmDelete(false)
  }
  function move(from: number, to: number) {
    if (!draft || from === to || to < 0 || to >= draft.songs.length) return
    const reordered = [...draft.songs]
    const [song] = reordered.splice(from, 1)
    reordered.splice(to, 0, song)
    setDraft({ ...draft, songs: reordered })
  }

  function songIndexAtPointer(event: PointerEvent<HTMLSpanElement>) {
    const row = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>('[data-song-position]')
    return row && row.parentElement === event.currentTarget.closest('ol')
      ? Number(row.dataset.songPosition)
      : -1
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (calendar?.mode === 'songs' || !draft || busy || !canFinalize) return
    if (calendar?.mode === 'reschedule' && draft.eventDate === calendar.date) return
    setBusy(true)
    const id = draft.id
    if (await editor.close(true)) {
      if (calendar && onCalendarReturn) {
        onCalendarReturn(draft.eventDate ?? calendar.date)
        return
      }
      setActiveId(id)
      setNotice('Setlist salvo na sua conta.')
    }
    setBusy(false)
  }
  async function back() {
    if (draft && !(await editor.close())) return
    if (calendar && onCalendarReturn) {
      onCalendarReturn(calendar.date)
      return
    }
    setActiveId(null)
    setError('')
    setNotice('')
    setConfirmDelete(false)
  }
  async function remove() {
    if (!active || busy) return
    setBusy(true)
    setError('')
    try {
      if (!preview) {
        await api(
          `/library/setlists/${active.id}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
          LIBRARY_REQUEST_TIMEOUT_MS,
        )
      }
      setSetlists((items) => items.filter((item) => item.id !== active.id))
      setActiveId(null)
      setConfirmDelete(false)
      setNotice('Setlist excluído.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível excluir o setlist.')
    } finally {
      setBusy(false)
    }
  }

  const calendarTitle =
    calendar?.mode === 'songs'
      ? 'Montar setlist'
      : calendar?.mode === 'reschedule'
        ? 'Reagendar evento'
        : calendar?.event
          ? 'Editar evento'
          : 'Adicionar evento'
  const compactCalendarForm = calendar && calendar.mode !== 'songs'
  const editorToolbar = draft && (
    <div className="custom-editor-toolbar">
      {calendar?.mode === 'songs' ? (
        <button
          type="button"
          className="repertoire-action custom-primary"
          disabled={busy}
          onClick={() => void back()}
        >
          Concluir
        </button>
      ) : (
        <button
          form="custom-setlist-form"
          className="repertoire-action custom-primary"
          type="submit"
          disabled={
            busy ||
            !canFinalize ||
            (calendar?.mode === 'reschedule' && draft.eventDate === calendar.date)
          }
        >
          {busy
            ? 'Salvando…'
            : calendar?.mode === 'reschedule'
              ? 'Salvar nova data'
              : calendar
                ? 'Salvar evento'
                : 'Salvar setlist'}
        </button>
      )}
      {calendar?.mode !== 'reschedule' && (
        <span role="status" className="custom-save-status">
          {editor.saving
            ? 'Salvando automaticamente…'
            : editor.error
              ? 'Alterações pendentes. Tente salvar novamente.'
              : editor.dirty
                ? 'Alterações pendentes…'
                : preview
                  ? 'Salvamento automático na prévia'
                  : editor.persisted
                    ? 'Salvo automaticamente na sua conta'
                    : 'Salvamento automático ativado'}
        </span>
      )}
      {editor.error && (
        <button
          type="button"
          className="repertoire-action"
          disabled={editor.saving}
          onClick={() => {
            void editor.retry()
          }}
        >
          Tentar salvar rascunho
        </button>
      )}
    </div>
  )
  const content = (
    <section className="custom-setlists" aria-labelledby="custom-setlists-heading">
      <header
        className={`custom-setlists-heading${draft ? ' custom-setlists-heading-editing' : ''}`}
      >
        <div>
          {!calendar && (draft || active) && (
            <button className="repertoire-clear" disabled={busy} onClick={() => void back()}>
              <ArrowLeft size={16} /> Voltar aos meus setlists
            </button>
          )}
          <h2 id="custom-setlists-heading" ref={heading} tabIndex={calendar ? undefined : -1}>
            {draft
              ? calendar
                ? calendarTitle
                : 'Personalizar setlist'
              : (active?.title ?? 'Meus setlists')}
          </h2>
          {calendar?.mode !== 'details' && (
            <p>
              {calendar
                ? draft?.title
                : draft
                  ? 'Escolha as músicas e organize a ordem da sua apresentação.'
                  : active
                    ? `${active.songs.length} músicas na sua ordem. Abra uma música para estudar.`
                    : 'Monte seu repertório e acesse seus setlists em qualquer dispositivo com sua conta.'}
            </p>
          )}
        </div>
        {!compactCalendarForm && editorToolbar}
        {!draft && !active && (
          <button
            className="repertoire-action custom-primary"
            disabled={loading || Boolean(loadError)}
            onClick={() => edit()}
          >
            <Plus size={17} /> Criar setlist
          </button>
        )}
        {active && !draft && (
          <div className="custom-actions">
            <button className="repertoire-action" disabled={busy} onClick={() => edit(active)}>
              <Pencil size={16} /> Editar setlist
            </button>
            <button
              className="repertoire-action"
              disabled={busy}
              onClick={() => {
                setConfirmDelete(true)
                setNotice('')
              }}
            >
              <Trash2 size={16} /> Excluir setlist
            </button>
          </div>
        )}
      </header>
      {loading && <p role="status">Carregando seus setlists…</p>}
      {loadError && (
        <div className="custom-feedback">
          <p role="alert">{loadError}</p>
          <button
            className="repertoire-action"
            onClick={() => {
              setLoading(true)
              setLoadError('')
              setReload((value) => value + 1)
            }}
          >
            Tentar novamente
          </button>
        </div>
      )}
      {(error || editor.error) && (
        <p className="checkout-error" role="alert">
          {error || editor.error}
        </p>
      )}
      {notice && (
        <p className="custom-feedback" role="status">
          {notice}
        </p>
      )}
      {confirmDelete && active && !draft && (
        <div className="custom-feedback" role="group" aria-label="Confirmar exclusão">
          <p>Excluir “{active.title}”? As músicas continuam na sua biblioteca.</p>
          <div className="custom-actions">
            <button className="repertoire-action" disabled={busy} onClick={remove}>
              {busy ? 'Excluindo…' : 'Confirmar exclusão'}
            </button>
            <button
              className="repertoire-action"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
      {draft ? (
        <form id="custom-setlist-form" onSubmit={save}>
          <fieldset className="custom-editor" disabled={busy}>
            <legend className="sr-only">Personalizar setlist</legend>
            {calendar?.mode === 'reschedule' ? (
              <SetlistCalendarDatePicker
                value={draft.eventDate}
                onChange={(eventDate) => setDraft({ ...draft, eventDate })}
              />
            ) : (
              calendar?.mode !== 'songs' && (
                <>
                  <div className="custom-metadata">
                    <div className="custom-name">
                      <label htmlFor="custom-setlist-title">
                        {calendar ? 'Nome do evento' : 'Nome do setlist'}
                      </label>
                      <input
                        id="custom-setlist-title"
                        value={draft.title}
                        required
                        maxLength={100}
                        placeholder="Ex.: Casamento da Ana e do Pedro"
                        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                      />
                    </div>
                    <LibrarySelect
                      className="custom-name"
                      label={calendar ? 'Tipo de evento' : 'Tipo do setlist'}
                      id="custom-setlist-type"
                      value={draft.type}
                      onChange={(event) => {
                        const type = event.target.value as SetlistType
                        setDraft({
                          ...draft,
                          type,
                          eventDate: type === 'personal' ? null : draft.eventDate,
                        })
                      }}
                    >
                      {Object.entries(SETLIST_TYPES)
                        .filter(([value]) => !calendar || value !== 'personal')
                        .map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                    </LibrarySelect>
                    <div className="custom-name">
                      <label htmlFor="custom-setlist-date">Data do evento</label>
                      <input
                        id="custom-setlist-date"
                        type="date"
                        value={draft.eventDate ?? ''}
                        disabled={draft.type === 'personal'}
                        required={draft.type !== 'personal'}
                        onChange={(event) =>
                          setDraft({ ...draft, eventDate: event.target.value || null })
                        }
                        aria-describedby="custom-setlist-expiry"
                      />
                    </div>
                  </div>
                  <p id="custom-setlist-expiry" className="custom-expiry-help">
                    {draft.type === 'personal'
                      ? 'Setlist próprio: sem vencimento. Use para seus estudos e playlists.'
                      : 'O setlist fica inativo no dia seguinte à data do evento. Você pode editar a data para reutilizá-lo.'}
                  </p>
                </>
              )
            )}
            {(!calendar || calendar.mode === 'songs') && (
              <div className="custom-editor-columns">
                <section className="custom-panel" aria-labelledby="custom-available-heading">
                  <h3 id="custom-available-heading">Adicionar músicas</h3>
                  <label className="sr-only" htmlFor="custom-song-search">
                    Buscar músicas para adicionar
                  </label>
                  <input
                    id="custom-song-search"
                    type="search"
                    placeholder="Busque por música ou artista…"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <div className="custom-song-filters">
                    <LibrarySelect
                      label="Estilo"
                      value={songStyle}
                      onChange={(event) => {
                        const nextStyle = event.target.value
                        setSongStyle(nextStyle)
                        if (!artistCountsByStyle(songs, nextStyle).has(songArtist))
                          setSongArtist('')
                      }}
                    >
                      <option value="">Todos os estilos</option>
                      {songStyles.map((style) => (
                        <option key={style} value={style}>
                          {localizedStyle(style)}
                        </option>
                      ))}
                    </LibrarySelect>
                    <LibrarySelect
                      label="Banda / artista"
                      value={activeSongArtist}
                      onChange={(event) => setSongArtist(event.target.value)}
                    >
                      <option value="">Todas as bandas e artistas</option>
                      {[...songArtists].map(([artist, count]) => (
                        <option key={artist} value={artist}>
                          {artist} ({count})
                        </option>
                      ))}
                    </LibrarySelect>
                  </div>
                  <p>{matches.length} músicas disponíveis no seu acesso</p>
                  <ul className="custom-available-list">
                    {matches.map((song) => (
                      <li key={song.id}>
                        <span className="custom-song-label">
                          <strong>{song.title}</strong>
                          <small>{songDescription(song)}</small>
                        </span>
                        <button
                          type="button"
                          className="repertoire-action"
                          aria-label={`Adicionar ${song.title} de ${song.artist || 'artista não informado'}`}
                          disabled={
                            draftIds.has(song.id) || draft.songs.length >= MAX_SETLIST_SONGS
                          }
                          onClick={() =>
                            setDraft({
                              ...draft,
                              songs: [
                                ...draft.songs,
                                {
                                  title: song.title,
                                  artist: song.artist,
                                  instrument: song.instrument,
                                },
                              ],
                            })
                          }
                        >
                          <Plus size={16} /> {draftIds.has(song.id) ? 'Adicionada' : 'Adicionar'}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {!matches.length && <p>Nenhuma música encontrada. Experimente outro nome.</p>}
                </section>
                <section className="custom-panel" aria-labelledby="custom-order-heading">
                  <h3 id="custom-order-heading">
                    Ordem do setlist{' '}
                    <span>
                      ({draft.songs.length}/{MAX_SETLIST_SONGS})
                    </span>
                  </h3>
                  <p>Arraste pelo puxador ou use as setas para mudar a ordem.</p>
                  {unavailable && (
                    <p className="checkout-error" role="alert">
                      Remova as músicas indisponíveis no seu acesso antes de salvar.
                    </p>
                  )}
                  {!draft.songs.length && (
                    <p className="custom-empty">
                      Adicione a primeira música para começar seu setlist.
                    </p>
                  )}
                  <ol className="custom-song-list" aria-label="Ordem das músicas">
                    {draft.songs.map((song, index) => (
                      <li
                        key={setlistSongId(song)}
                        data-song-position={index}
                        data-dragging={drag?.from === index || undefined}
                        data-drop-target={
                          drag?.over === index && drag.from !== index
                            ? drag.from < index
                              ? 'after'
                              : 'before'
                            : undefined
                        }
                      >
                        {draft.songs.length > 1 && (
                          <span
                            className="custom-song-grip"
                            aria-hidden="true"
                            onPointerDown={(event) => {
                              if (event.button !== 0 || !event.isPrimary) return
                              const row = event.currentTarget.closest('li')
                              if (!row) return
                              const bounds = row.getBoundingClientRect()
                              event.currentTarget.setPointerCapture(event.pointerId)
                              setDrag({
                                pointerId: event.pointerId,
                                from: index,
                                over: index,
                                x: event.clientX,
                                y: event.clientY,
                                offsetX: event.clientX - bounds.left,
                                offsetY: event.clientY - bounds.top,
                                width: bounds.width,
                                overlayRoot: row.closest('dialog') ?? document.body,
                              })
                            }}
                            onPointerMove={(event) => {
                              if (drag?.pointerId !== event.pointerId) return
                              const over = songIndexAtPointer(event)
                              setDrag({ ...drag, over, x: event.clientX, y: event.clientY })
                            }}
                            onPointerUp={(event) => {
                              if (drag?.pointerId !== event.pointerId) return
                              move(drag.from, songIndexAtPointer(event))
                              setDrag(null)
                            }}
                            onLostPointerCapture={(event) => {
                              setDrag((current) =>
                                current?.pointerId === event.pointerId ? null : current,
                              )
                            }}
                          >
                            <GripVertical size={19} />
                          </span>
                        )}
                        <span className="custom-song-number">{index + 1}</span>
                        <span className="custom-song-label">
                          <strong>{song.title}</strong>
                          <small>{songDescription(song)}</small>
                          {!available.has(setlistSongId(song)) && (
                            <small>Indisponível no seu acesso</small>
                          )}
                        </span>
                        <div className="custom-order-actions">
                          <button
                            type="button"
                            aria-label={`Mover ${song.title} para cima`}
                            disabled={index === 0}
                            onClick={() => move(index, index - 1)}
                          >
                            <ArrowUp size={17} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Mover ${song.title} para baixo`}
                            disabled={index === draft.songs.length - 1}
                            onClick={() => move(index, index + 1)}
                          >
                            <ArrowDown size={17} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remover ${song.title}`}
                            onClick={() =>
                              setDraft({
                                ...draft,
                                songs: draft.songs.filter((_, position) => position !== index),
                              })
                            }
                          >
                            <X size={17} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {drag &&
                    draggedSong &&
                    createPortal(
                      <div
                        className="custom-song-drag-preview"
                        aria-hidden="true"
                        style={{
                          width: drag.width,
                          transform: `translate3d(${drag.x - drag.offsetX}px, ${drag.y - drag.offsetY}px, 0)`,
                        }}
                      >
                        <div className="custom-song-drag-card">
                          <span className="custom-song-grip">
                            <GripVertical size={19} />
                          </span>
                          <span className="custom-song-number">{drag.from + 1}</span>
                          <span className="custom-song-label">
                            <strong>{draggedSong.title}</strong>
                            <small>{songDescription(draggedSong)}</small>
                          </span>
                        </div>
                      </div>,
                      drag.overlayRoot,
                    )}
                </section>
              </div>
            )}
          </fieldset>
          {compactCalendarForm && (
            <footer className="setlist-calendar-form-footer">{editorToolbar}</footer>
          )}
        </form>
      ) : active ? (
        <>
          <p className="custom-setlist-summary">
            {SETLIST_TYPES[active.type ?? 'personal']} ·{' '}
            {active.eventDate ? active.eventDate.split('-').reverse().join('/') : 'Sem vencimento'}{' '}
            ·{' '}
            {expired
              ? 'Inativo — evento encerrado'
              : active.status === 'draft'
                ? 'Rascunho'
                : 'Ativo'}
          </p>
          {expired && (
            <p className="custom-feedback">
              A data deste evento já passou. Edite a data para reativar este setlist.
            </p>
          )}
          <ol
            className="custom-song-list custom-saved-songs"
            aria-label="Músicas do setlist personalizado"
          >
            {active.songs.map((song, index) => {
              const current = available.get(setlistSongId(song))
              const files = current?.assets?.filter(isScoreAttachment) ?? []
              return (
                <li key={setlistSongId(song)}>
                  <span className="custom-song-number">{index + 1}</span>
                  <span className="custom-song-label">
                    <strong>{song.title}</strong>
                    <small>{songDescription(song)}</small>
                  </span>
                  {current && !expired ? (
                    <div className="custom-saved-song-actions">
                      <button
                        type="button"
                        className="repertoire-action"
                        aria-label={`Abrir materiais de ${song.title}`}
                        onClick={() => onOpenSong(current.id)}
                      >
                        <FileMusic size={17} /> Abrir
                      </button>
                      {!preview && active.status !== 'draft' && files.length > 0 && (
                        <button
                          type="button"
                          className="repertoire-action"
                          aria-label={`Compartilhar partitura de ${song.title}`}
                          onClick={() => setShareScore({ title: song.title, files })}
                        >
                          <Share2 size={17} /> Compartilhar
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="repertoire-unavailable">
                      {expired ? 'Evento encerrado' : 'Indisponível no seu acesso'}
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
          {shareScore && (
            <ScoreShareDialog
              title={shareScore.title}
              scores={shareScore.files}
              token={token}
              onClose={() => setShareScore(null)}
            />
          )}
        </>
      ) : (
        !loading &&
        !loadError && (
          <>
            {!setlists.length && (
              <div className="custom-empty">
                <ListMusic size={30} />
                <h3>Seu repertório, do seu jeito.</h3>
                <p>Crie seu primeiro setlist para um show, uma cerimônia ou seus estudos.</p>
              </div>
            )}
            <div
              className="custom-list-filter"
              role="group"
              aria-label="Filtrar e ordenar meus setlists"
            >
              <div className="custom-name custom-list-search">
                <label htmlFor="custom-setlist-search">Buscar setlists</label>
                <input
                  id="custom-setlist-search"
                  type="search"
                  placeholder="Busque pelo nome…"
                  value={listSearch}
                  onChange={(event) => setListSearch(event.target.value)}
                />
              </div>
              <LibrarySelect
                className="custom-name"
                label="Filtrar por tipo"
                id="custom-setlist-type-filter"
                value={selectedType}
                onChange={(event) => setTypeFilter(event.target.value)}
              >
                <option value="all">Todos os tipos</option>
                {typeOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </LibrarySelect>
              <LibrarySelect
                className="custom-name"
                label="Exibir setlists"
                id="custom-setlist-filter"
                value={selectedStatus}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="active">{hasDraft ? 'Ativos e rascunhos' : 'Ativos'}</option>
                {hasReady && <option value="ready">Ativos finalizados</option>}
                {hasDraft && <option value="draft">Rascunhos</option>}
                {hasExpired && <option value="expired">Inativos</option>}
                <option value="all">Todos</option>
              </LibrarySelect>
              <LibrarySelect
                className="custom-name"
                label="Ordenar setlists"
                id="custom-setlist-sort"
                value={sort}
                onChange={(event) => setSort(event.target.value)}
              >
                <option value="date-asc">Data: mais próxima</option>
                <option value="date-desc">Data: mais distante</option>
                <option value="name-asc">Nome: A–Z</option>
                <option value="name-desc">Nome: Z–A</option>
                <option value="recent">Editados recentemente</option>
              </LibrarySelect>
              <div className="custom-name">
                <label htmlFor="custom-setlist-date-from">Data inicial</label>
                <input
                  id="custom-setlist-date-from"
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(event) => setDateFrom(event.target.value)}
                />
              </div>
              <div className="custom-name">
                <label htmlFor="custom-setlist-date-to">Data final</label>
                <input
                  id="custom-setlist-date-to"
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(event) => setDateTo(event.target.value)}
                />
              </div>
            </div>
            <div className="custom-list-summary">
              <p role="status">
                {filteredSetlists.length} de {setlists.length}{' '}
                {setlists.length === 1 ? 'setlist' : 'setlists'}
              </p>
              {hasListFilters && (
                <button className="repertoire-clear" onClick={clearListFilters}>
                  Limpar filtros
                </button>
              )}
            </div>
            {dateFrom && dateTo && dateFrom > dateTo && (
              <p className="checkout-error" role="alert">
                A data inicial deve ser anterior ou igual à data final.
              </p>
            )}
            {setlists.length > 0 && !filteredSetlists.length && (
              <p>Nenhum setlist nesta seleção.</p>
            )}
            <div className="library-setlist-grid">
              {filteredSetlists.map((setlist) => (
                <button
                  className={`library-setlist-card${isSetlistExpired(setlist, today) ? ' custom-setlist-expired' : ''}`}
                  key={setlist.id}
                  aria-label={`Abrir meu setlist ${setlist.title || 'Sem nome'}`}
                  onClick={() => {
                    setActiveId(setlist.id)
                    setNotice('')
                    setError('')
                  }}
                >
                  <span className="library-setlist-card-top">
                    <ListMusic size={18} /> {SETLIST_TYPES[setlist.type ?? 'personal']}
                  </span>
                  <strong>{setlist.title || 'Setlist sem nome'}</strong>
                  <span className="custom-setlist-meta">
                    {setlist.eventDate
                      ? setlist.eventDate.split('-').reverse().join('/')
                      : 'Sem vencimento'}{' '}
                    ·{' '}
                    {isSetlistExpired(setlist, today)
                      ? 'Inativo'
                      : setlist.status === 'draft'
                        ? 'Rascunho'
                        : 'Ativo'}
                  </span>
                  <span className="library-setlist-preview">
                    {setlist.songs
                      .slice(0, 3)
                      .map((song) => song.title)
                      .join(' · ')}
                  </span>
                  <span className="library-setlist-card-footer">
                    {setlist.songs.length} músicas · Abrir setlist
                  </span>
                </button>
              ))}
            </div>
          </>
        )
      )}
    </section>
  )

  return calendar ? (
    <StudyDialog
      title={calendarTitle}
      label={calendarTitle}
      closeLabel="Fechar formulário do evento"
      className={`setlist-calendar-dialog setlist-calendar-editor-dialog${calendar.mode === 'songs' ? ' setlist-calendar-playlist-dialog' : calendar.mode === 'reschedule' ? ' setlist-calendar-details-dialog setlist-calendar-reschedule-dialog' : ' setlist-calendar-details-dialog'}`}
      onClose={() => {
        if (!busy) void back()
      }}
    >
      {content}
    </StudyDialog>
  ) : (
    content
  )
}
