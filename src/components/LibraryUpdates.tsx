import { useState } from 'react'
import { englishSite } from '../lib/site-language'
import { InfoDialog } from './InfoDialog'

const update = englishSite
  ? {
      title: 'What’s new in Music Library',
      text: 'The violin score catalog has been updated. See what’s available with your library access.',
      items: [
        'The Complete plan now includes 16 new guided gospel scores, including Yeshua, Santo pra Sempre, and Porque Ele Vive.',
        'New scores include Sublime (excerpt), Meu Prazer, Gratitude, Wedding March, Eu e Minha Casa, and Yellow (Bridgerton).',
        'Use the setlist calendar to plan events and organize your music for each performance.',
        'Add songs and find drafts more easily in the updated setlist editor.',
        'Filter the repertoire and guided scores by band or artist.',
      ],
    }
  : {
      title: 'Novidades na Music Library',
      text: 'O catálogo de partituras para violino foi atualizado. Confira o que está disponível no seu acesso.',
      items: [
        'O plano Completo ganhou 16 partituras gospel guiadas em vídeo, incluindo Yeshua, Santo pra Sempre e Porque Ele Vive.',
        'As novas partituras são Sublime (trecho), Meu Prazer, Gratitude, Marcha Nupcial, Eu e Minha Casa e Yellow (Bridgerton).',
        'Use o calendário de setlists para agendar eventos e organizar o repertório de cada apresentação.',
        'Adicione músicas e consulte seus rascunhos na tela atualizada de setlists.',
        'Filtre o repertório e as partituras guiadas por banda ou artista.',
      ],
    }

export function LibraryUpdates({ userId }: { userId: string }) {
  const storageKey = `ml:library-updates:gospel-guides-dec-2026:${userId}`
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
