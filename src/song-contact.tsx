import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ContactBubble } from './components/ContactBubble'

function SongContact() {
  const [open, setOpen] = useState(false)
  return <ContactBubble open={open} onOpenChange={setOpen} />
}

export function mountSongContact(element: HTMLElement) {
  createRoot(element).render(<SongContact />)
}
