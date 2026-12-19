import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function InfoDialog({
  info,
  onClose,
  closeLabel = 'Fechar informações',
  confirmLabel = 'Entendi',
  children,
}: {
  info: { title: string; text: string; items?: readonly string[] } | null
  onClose: () => void
  closeLabel?: string
  confirmLabel?: string
  children?: ReactNode
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = dialogRef.current
    if (info && !dialog?.open) dialog?.showModal()
    else if (!info && dialog?.open) dialog.close()
  }, [info])
  return (
    <dialog
      ref={dialogRef}
      className="info-dialog"
      aria-labelledby={titleId}
      onCancel={onClose}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
    >
      <div className="dialog-content">
        <button className="dialog-close" aria-label={closeLabel} onClick={onClose}>
          <X size={21} />
        </button>
        <span className="eyebrow">
          <i />
          MUSIC LIBRARY
        </span>
        <h2 id={titleId}>{info?.title}</h2>
        <p>{info?.text}</p>
        {info?.items && (
          <ul>
            {info.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
        {children}
        <button className="button button-gold" onClick={onClose}>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
