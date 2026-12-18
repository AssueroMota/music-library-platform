import { useState } from 'react'
import { englishSite } from '../lib/site-language'
import { InfoDialog } from './InfoDialog'

const update = englishSite
  ? {
      title: 'What’s new in Music Library',
      text: 'Explore 40 recent additions for violin: 20 scores to read and 20 guided video scores.',
      items: [
        'The Complete plan now includes 16 new guided gospel scores, including Yeshua, Santo pra Sempre, and Porque Ele Vive.',
        'New scores include Sublime (excerpt), Meu Prazer, Gratitude, Wedding March, Eu e Minha Casa, and Yellow (Bridgerton).',
        'We plan to publish 50 more scores by next week.',
      ],
    }
  : {
      title: 'Novidades na Music Library',
      text: 'Confira 40 adições recentes para violino: 20 partituras para leitura e 20 guiadas em vídeo.',
      items: [
        'O plano Completo ganhou 16 partituras gospel guiadas em vídeo, incluindo Yeshua, Santo pra Sempre e Porque Ele Vive.',
        'As novas partituras são Sublime (trecho), Meu Prazer, Gratitude, Marcha Nupcial, Eu e Minha Casa e Yellow (Bridgerton).',
        'A previsão é publicar mais 50 partituras até a próxima semana.',
      ],
    }

export function LibraryUpdates({ userId = 'offer' }: { userId?: string }) {
  const storageKey = `ml:library-updates:catalog-offer-dec-2026:${userId}`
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
