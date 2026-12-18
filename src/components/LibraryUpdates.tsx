import { useState } from 'react'
import { englishSite } from '../lib/site-language'
import { InfoDialog } from './InfoDialog'

const update = englishSite
  ? {
      title: 'What’s new in Music Library',
      text: 'The violin score catalog has been updated. See what’s available with your library access.',
      items: [
        'Explore the updated catalog, including Autumn Leaves and My Way.',
        'Use the setlist calendar to plan events and organize your music for each performance.',
        'Add songs and find drafts more easily in the updated setlist editor.',
        'Filter the repertoire and guided scores by band or artist.',
        'The Basic plan now includes 124 scores. The Complete plan includes 160, including 36 guided video scores.',
      ],
    }
  : {
      title: 'Novidades na Music Library',
      text: 'O catálogo de partituras para violino foi atualizado. Confira o que está disponível no seu acesso.',
      items: [
        'Explore o catálogo atualizado, com partituras como Autumn Leaves e My Way.',
        'Use o calendário de setlists para agendar eventos e organizar o repertório de cada apresentação.',
        'Adicione músicas e consulte seus rascunhos na tela atualizada de setlists.',
        'Filtre o repertório e as partituras guiadas por banda ou artista.',
        'O Básico reúne 124 partituras. O Completo reúne 160, incluindo 36 guiadas em vídeo.',
      ],
    }

export function LibraryUpdates({ userId }: { userId: string }) {
  const storageKey = `ml:library-updates:catalog-dec-2026:${userId}`
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== 'seen'
    } catch {
      return true
    }
  })

  return (
    <InfoDialog
      info={open ? update : null}
      onClose={() => {
        setOpen(false)
        try {
          localStorage.setItem(storageKey, 'seen')
        } catch {
          // The dialog can still be dismissed when storage is unavailable.
        }
      }}
      closeLabel={englishSite ? 'Close updates' : 'Fechar novidades'}
      confirmLabel={englishSite ? 'Got it' : 'Entendi'}
    />
  )
}
