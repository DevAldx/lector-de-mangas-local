import { useState, type ReactElement } from 'react'
import { Loader2 } from 'lucide-react'
import { Modal } from './Modal'

interface ConfirmModalProps {
  title: string
  message: string
  confirmLabel: string
  danger?: boolean
  onClose: () => void
  onConfirm: () => Promise<void> | void
}

export function ConfirmModal({
  title,
  message,
  confirmLabel,
  danger = false,
  onClose,
  onConfirm
}: ConfirmModalProps): ReactElement {
  const [busy, setBusy] = useState(false)

  const handleConfirm = async () => {
    if (busy) return
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={title}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <button className="button button-secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            className={`button ${danger ? 'button-danger' : 'button-primary'}`}
            onClick={() => void handleConfirm()}
            disabled={busy}
          >
            {busy ? <Loader2 size={15} className="is-spinning" /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 12.5, lineHeight: 1.6 }}>
        {message}
      </p>
    </Modal>
  )
}
