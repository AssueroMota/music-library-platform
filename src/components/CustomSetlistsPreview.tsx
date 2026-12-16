import { useState } from 'react'
import { setlistSongId, setlistToday, type CustomSetlist } from '../../shared/custom-setlists'
import { publicRepertoire } from '../data/public-repertoire'
import { CustomSetlists } from './CustomSetlists'

const songs = publicRepertoire.map(([title, artist, style]) => {
  const song = { title, artist, instrument: 'violin' }
  return { ...song, style, id: setlistSongId(song) }
})

const example: CustomSetlist = {
  id: 'setlist-de-exemplo',
  title: 'Meu repertório',
  type: 'event',
  eventDate: setlistToday(),
  status: 'ready',
  songs: songs.slice(0, 3).map(({ title, artist, instrument }) => ({ title, artist, instrument })),
}

export function CustomSetlistsPreview() {
  const [selected, setSelected] = useState<string>()

  return (
    <main className="checkout-page member-page member-page-authenticated">
      <div className="checkout-status-card member-library">
        <p>Prévia local. As alterações ficam disponíveis até recarregar a página.</p>
        <CustomSetlists
          songs={songs}
          token=""
          previewSetlists={[example]}
          initialSetlistId={example.id}
          onOpenSong={(id) => setSelected(songs.find((song) => song.id === id)?.title)}
        />
        {selected && <p role="status">Música selecionada: {selected}</p>}
      </div>
    </main>
  )
}
