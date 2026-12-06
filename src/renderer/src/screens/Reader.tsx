import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement
} from 'react'
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GalleryHorizontal,
  ImageOff,
  Maximize,
  Minimize,
  RotateCcw,
  Rows3,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import type { ChapterContent, Manga } from '../../../shared/types'
import { clamp, formatPageRange } from '../lib/format'
import { errorMessage } from '../lib/errors'
import { ZOOM_MAX, ZOOM_MIN, stepZoom, wheelZoom } from '../lib/zoom'
import { useLibrary } from '../state/LibraryProvider'
import { useToast } from '../state/ToastProvider'
import type { ReaderTarget } from '../types'

interface ReaderProps {
  manga: Manga
  target: ReaderTarget
  onClose: () => void
  onFullscreenChange: (fullscreen: boolean) => void
}

const UI_HIDE_DELAY = 2600
const PAGE_FLIP_MS = 480

type FlipDirection = 'next' | 'prev'

interface PageFlip {
  from: number
  to: number
  direction: FlipDirection
  id: number
}

function fitSize(
  meta: { width: number; height: number } | null | undefined,
  stage: { width: number; height: number },
  zoom: number,
  maxWidth = stage.width
): { width: number; height: number } | null {
  if (!meta || stage.width <= 0 || stage.height <= 0 || maxWidth <= 0) return null
  const fit = Math.min(maxWidth / meta.width, stage.height / meta.height)
  return {
    width: Math.max(1, Math.floor(meta.width * fit * zoom)),
    height: Math.max(1, Math.floor(meta.height * fit * zoom))
  }
}

function lastSpreadStart(total: number): number {
  const last = Math.max(0, total - 1)
  return last - (last % 2)
}

export function Reader({ manga, target, onClose, onFullscreenChange }: ReaderProps): ReactElement {
  const { state, updateSettings, queueProgress, flushProgress } = useLibrary()
  const { showToast } = useToast()
  const mode = state?.settings.readingMode ?? 'vertical'

  const [chapterId, setChapterId] = useState(target.chapterId)
  const [chapter, setChapter] = useState<ChapterContent | null>(null)
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [fullscreen, setFullscreen] = useState(false)
  const [uiVisible, setUiVisible] = useState(true)
  const [imageState, setImageState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 })
  const [verticalWidth, setVerticalWidth] = useState(0)
  const [flip, setFlip] = useState<PageFlip | null>(null)

  const entryPageRef = useRef<number | 'last'>(target.page)
  const flipCounter = useRef(0)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const holdUi = useRef(false)
  const fullscreenRef = useRef(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const hScrollRef = useRef<HTMLDivElement>(null)
  const vScrollRef = useRef<HTMLDivElement>(null)
  const scrollRaf = useRef(0)
  const zoomRef = useRef(1)
  const [verticalShift, setVerticalShift] = useState(0)
  const wheelAnchorRef = useRef<{
    target: HTMLImageElement
    mode: 'vertical' | 'horizontal'
    u: number
    v: number
    clientX: number
    clientY: number
  } | null>(null)

  const total = chapter?.pages.length ?? 0

  const chapterIndex = useMemo(() => {
    const index = manga.chapters.findIndex((item) => item.id === chapterId)
    return index >= 0 ? index : (chapter?.chapterIndex ?? 0)
  }, [manga.chapters, chapterId, chapter?.chapterIndex])

  const previousChapterId = chapterIndex > 0 ? manga.chapters[chapterIndex - 1]?.id ?? null : null
  const nextChapterId =
    chapterIndex >= 0 && chapterIndex < manga.chapters.length - 1
      ? manga.chapters[chapterIndex + 1]?.id ?? null
      : null

  const pageUrl = useCallback(
    (index: number) =>
      `mreader://page/${encodeURIComponent(manga.id)}/${encodeURIComponent(chapterId)}/${index}`,
    [manga.id, chapterId]
  )

  /* ---------- Carga de capítulo ---------- */

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError(null)
    setChapter(null)

    window.mangaAPI
      .getChapter(manga.id, chapterId)
      .then((content) => {
        if (!active) return
        const requested = entryPageRef.current
        const start =
          requested === 'last'
            ? Math.max(0, content.pages.length - 1)
            : clamp(requested, 0, Math.max(0, content.pages.length - 1))
        setChapter(content)
        setPage(start)
        setLoading(false)
      })
      .catch((error) => {
        if (!active) return
        setLoadError(errorMessage(error))
        setLoading(false)
      })

    return () => {
      active = false
    }
  }, [manga.id, chapterId])

  /* ---------- Progreso ---------- */

  useEffect(() => {
    if (!chapter || chapter.chapterId !== chapterId || chapter.pages.length === 0) return
    const spread = mode === 'horizontal' && chapter.pages.length > 1
    const progressPage = spread ? Math.min(page + 1, chapter.pages.length - 1) : page
    queueProgress(manga.id, chapterId, clamp(progressPage, 0, chapter.pages.length - 1))
  }, [chapter, chapterId, mode, page, manga.id, queueProgress])

  useEffect(() => {
    return () => {
      flushProgress()
    }
  }, [flushProgress])

  /* ---------- Ventana completa ---------- */

  useEffect(() => {
    let active = true
    window.mangaAPI
      .getWindowState()
      .then((windowState) => {
        if (active) setFullscreen(windowState.fullscreen)
      })
      .catch(() => undefined)
    const unsubscribe = window.mangaAPI.onWindowState((windowState) => setFullscreen(windowState.fullscreen))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    fullscreenRef.current = fullscreen
    onFullscreenChange(fullscreen)
  }, [fullscreen, onFullscreenChange])

  useEffect(() => {
    return () => {
      if (fullscreenRef.current) void window.mangaAPI.setFullscreen(false)
    }
  }, [])

  const toggleFullscreen = useCallback(() => {
    void window.mangaAPI.setFullscreen(!fullscreen)
  }, [fullscreen])

  const handleClose = useCallback(() => {
    flushProgress()
    if (fullscreenRef.current) void window.mangaAPI.setFullscreen(false)
    onFullscreenChange(false)
    onClose()
  }, [flushProgress, onClose, onFullscreenChange])

  /* ---------- Auto-ocultar controles ---------- */

  const clearHideTimer = useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }, [])

  const scheduleHide = useCallback(() => {
    clearHideTimer()
    hideTimer.current = setTimeout(() => {
      if (!holdUi.current) setUiVisible(false)
    }, UI_HIDE_DELAY)
  }, [clearHideTimer])

  const revealUi = useCallback(() => {
    setUiVisible(true)
    scheduleHide()
  }, [scheduleHide])

  const holdControls = useCallback(
    (hold: boolean) => {
      holdUi.current = hold
      if (hold) {
        clearHideTimer()
        setUiVisible(true)
      } else {
        scheduleHide()
      }
    },
    [clearHideTimer, scheduleHide]
  )

  useEffect(() => {
    revealUi()
    return clearHideTimer
  }, [clearHideTimer, revealUi])

  /* ---------- Medición ---------- */

  useLayoutEffect(() => {
    const element = stageRef.current
    if (!element) return
    const update = () => {
      setStageSize({ width: element.clientWidth, height: element.clientHeight })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Al cargar el capítulo el scroller vertical aún no existe, por eso la
  // medición también depende de `chapter`: sin esto el zoom nunca cambia el
  // ancho de las páginas en modo vertical.
  useLayoutEffect(() => {
    if (mode !== 'vertical') return
    const element = vScrollRef.current
    if (!element) return
    const update = () => setVerticalWidth(element.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [mode, chapter])

  const isSpread = mode === 'horizontal' && total > 1

  // En modo manga se muestran dos páginas: la actual a la derecha y la siguiente a la izquierda.
  // Durante el giro, el lado que queda debajo mantiene la página que se está ocultando.
  const rightPage = flip?.direction === 'prev' ? flip.from : page
  const leftPage = isSpread
    ? flip?.direction === 'next'
      ? flip.from + 1
      : page + 1
    : null
  const hasLeftPage = leftPage !== null && leftPage >= 0 && leftPage < total

  const maxPageWidth = isSpread ? stageSize.width / 2 : stageSize.width
  const rightSize = useMemo(
    () => fitSize(chapter?.pages[rightPage], stageSize, zoom, maxPageWidth),
    [chapter, rightPage, stageSize, zoom, maxPageWidth]
  )
  const leftSize = useMemo(
    () =>
      hasLeftPage && leftPage !== null
        ? fitSize(chapter?.pages[leftPage], stageSize, zoom, maxPageWidth)
        : null,
    [chapter, hasLeftPage, leftPage, stageSize, zoom, maxPageWidth]
  )

  const leafFrontPage = flip ? (flip.direction === 'next' ? flip.from : flip.to) : null
  const leafBackPage = flip
    ? flip.direction === 'next'
      ? flip.to + 1
      : flip.from + 1
    : null
  const hasLeafFront = leafFrontPage !== null && leafFrontPage >= 0 && leafFrontPage < total
  const hasLeafBack = leafBackPage !== null && leafBackPage >= 0 && leafBackPage < total

  const visibleLast = isSpread ? Math.min(page + 1, total - 1) : page
  const lastPageStart = isSpread ? lastSpreadStart(total) : Math.max(0, total - 1)

  const verticalPagesWidth = verticalWidth > 0
    ? Math.round(Math.min(verticalWidth, 980) * zoom)
    : undefined

  /* ---------- Cambio de página / capítulo ---------- */

  const switchChapter = useCallback((nextId: string, startPage: number | 'last') => {
    entryPageRef.current = startPage
    setFlip(null)
    setChapter(null)
    setLoadError(null)
    setLoading(true)
    setChapterId(nextId)
  }, [])

  const goNext = useCallback(() => {
    const step = isSpread ? 2 : 1
    if (page + step < total) {
      const nextPage = page + step
      if (mode === 'horizontal') {
        flipCounter.current += 1
        setFlip({ from: page, to: nextPage, direction: 'next', id: flipCounter.current })
      }
      setPage(nextPage)
    } else if (nextChapterId) {
      switchChapter(nextChapterId, 0)
    } else {
      showToast('Has llegado al final del manga.', 'info')
    }
  }, [isSpread, mode, nextChapterId, page, showToast, switchChapter, total])

  const goPrevious = useCallback(() => {
    const step = isSpread ? 2 : 1
    if (page - step >= 0) {
      const previousPage = page - step
      if (mode === 'horizontal') {
        flipCounter.current += 1
        setFlip({ from: page, to: previousPage, direction: 'prev', id: flipCounter.current })
      }
      setPage(previousPage)
    } else if (previousChapterId) {
      switchChapter(previousChapterId, 'last')
    }
  }, [isSpread, mode, page, previousChapterId, switchChapter])

  const zoomIn = useCallback(() => {
    setZoom((value) => stepZoom(value, 1))
  }, [])

  const zoomOut = useCallback(() => {
    setZoom((value) => stepZoom(value, -1))
  }, [])

  const scrollToPage = useCallback((index: number, smooth = false) => {
    const scroller = vScrollRef.current
    if (!scroller) return
    const node = scroller.querySelector<HTMLElement>(`[data-page-index="${index}"]`)
    node?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' })
  }, [])

  const jumpToPage = useCallback(
    (index: number) => {
      if (!chapter) return
      let next = clamp(index, 0, Math.max(0, chapter.pages.length - 1))
      if (isSpread) next -= next % 2
      setFlip(null)
      setPage(next)
      if (mode === 'vertical') scrollToPage(next)
    },
    [chapter, isSpread, mode, scrollToPage]
  )

  // En modo manga la página actual siempre inicia una doble página.
  useEffect(() => {
    if (mode !== 'horizontal' || !chapter) return
    setPage((value) => (value % 2 === 1 ? value - 1 : value))
  }, [chapter, mode])

  // Al cargar un capítulo en vertical, colocar la vista en la página recordada.
  useEffect(() => {
    if (!chapter || mode !== 'vertical') return
    const frame = requestAnimationFrame(() => {
      scrollToPage(page)
      vScrollRef.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
    // `page` se omite a propósito: solo queremos reposicionar al cargar o cambiar de modo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter, mode, scrollToPage])

  // Al cambiar el zoom en vertical, mantener la página actual a la vista.
  useEffect(() => {
    if (!chapter || mode !== 'vertical') return
    const frame = requestAnimationFrame(() => scrollToPage(page))
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, mode, scrollToPage])

  /* ---------- Zoom con Ctrl + rueda ---------- */

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  // Ctrl + rueda amplía/reduce de forma gradual. Sin Ctrl la rueda conserva
  // su comportamiento (scroll vertical, selectores, etc.). preventDefault
  // evita el zoom nativo de Chromium/Electron sobre toda la ventana.
  useEffect(() => {
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      const current = zoomRef.current
      const next = wheelZoom(current, event.deltaY, event.deltaMode)
      if (next === current) return
      // Se captura la imagen bajo el cursor y la posición relativa (0–1)
      // dentro de ella: tras el zoom se reubica ese mismo punto. Se busca
      // entre las imágenes del lector porque en los bordes puede haber
      // superpuestos (zonas de navegación) que oculten el punto bajo el cursor.
      if (!wheelAnchorRef.current) {
        const scroller = mode === 'vertical' ? vScrollRef.current : hScrollRef.current
        const images = scroller ? Array.from(scroller.querySelectorAll('img')) : []
        let chosen: HTMLImageElement | null = null
        let chosenRect: DOMRect | null = null
        let best = Infinity
        for (const image of images) {
          const rect = image.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) continue
          const inside =
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom
          if (inside) {
            chosen = image
            chosenRect = rect
            break
          }
          const dx = Math.max(rect.left - event.clientX, 0, event.clientX - rect.right)
          const dy = Math.max(rect.top - event.clientY, 0, event.clientY - rect.bottom)
          const distance = dx * dx + dy * dy
          if (distance < best) {
            best = distance
            chosen = image
            chosenRect = rect
          }
        }
        if (chosen && chosenRect) {
          wheelAnchorRef.current = {
            target: chosen,
            mode,
            u: (event.clientX - chosenRect.left) / chosenRect.width,
            v: (event.clientY - chosenRect.top) / chosenRect.height,
            clientX: event.clientX,
            clientY: event.clientY
          }
        }
      }
      setZoom(next)
    }
    window.addEventListener('wheel', handleWheel, { passive: false })
    return () => window.removeEventListener('wheel', handleWheel)
  }, [mode])

  // Tras reorganizar el layout, desplaza el contenido para que el punto de la
  // imagen que estaba bajo el cursor siga exactamente bajo el cursor. Se
  // ejecuta en el mismo frame pero después del reposicionado de arriba. En
  // vertical, si el ancho aún cabe y no puede desplazarse, se compensa con un
  // pequeño desplazamiento visual del bloque de páginas.
  useEffect(() => {
    const anchor = wheelAnchorRef.current
    if (!anchor) return
    const frame = requestAnimationFrame(() => {
      wheelAnchorRef.current = null
      const scroller = anchor.mode === 'vertical' ? vScrollRef.current : hScrollRef.current
      if (!scroller || !anchor.target.isConnected) return
      const rect = anchor.target.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const pointX = rect.left + anchor.u * rect.width
      const pointY = rect.top + anchor.v * rect.height
      const deltaX = pointX - anchor.clientX
      const deltaY = pointY - anchor.clientY
      const beforeLeft = scroller.scrollLeft
      const beforeTop = scroller.scrollTop
      scroller.scrollLeft = beforeLeft + deltaX
      scroller.scrollTop = beforeTop + deltaY
      const appliedX = scroller.scrollLeft - beforeLeft
      const residualX = deltaX - appliedX
      if (anchor.mode === 'vertical' && Math.abs(residualX) > 0.5) {
        setVerticalShift((value) => value - residualX)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [zoom])

  // El desplazamiento residual solo existe mientras hay zoom; al volver al
  // tamaño original (o cambiar de capítulo/modo) se restablece el centrado.
  useEffect(() => {
    if (zoom <= 1.001) setVerticalShift(0)
  }, [zoom])

  useEffect(() => {
    setVerticalShift(0)
  }, [chapterId, mode])

  // Reiniciar el desplazamiento horizontal al cambiar de página.
  useLayoutEffect(() => {
    if (mode !== 'horizontal') return
    hScrollRef.current?.scrollTo({ top: 0, left: 0 })
  }, [page, chapterId, mode])

  // Estado de la imagen horizontal.
  useEffect(() => {
    setImageState('loading')
  }, [chapterId, page])

  // Limpiar el giro de página si la animación no termina (ventana oculta, etc.).
  useEffect(() => {
    if (!flip) return
    const timer = setTimeout(() => setFlip(null), PAGE_FLIP_MS + 160)
    return () => clearTimeout(timer)
  }, [flip])

  // Precargar las páginas de las dobles páginas contiguas.
  useEffect(() => {
    if (mode !== 'horizontal' || !chapter) return
    const offsets = isSpread ? [-2, -1, 1, 2, 3] : [-1, 1]
    for (const offset of offsets) {
      const index = page + offset
      if (index < 0 || index >= chapter.pages.length) continue
      const image = new Image()
      image.src = pageUrl(index)
    }
  }, [isSpread, mode, chapter, page, pageUrl])

  /* ---------- Scroll vertical ---------- */

  const handleVerticalScroll = useCallback(() => {
    if (scrollRaf.current) return
    scrollRaf.current = requestAnimationFrame(() => {
      scrollRaf.current = 0
      const scroller = vScrollRef.current
      if (!scroller) return
      const top = scroller.getBoundingClientRect().top
      const nodes = scroller.querySelectorAll<HTMLElement>('[data-page-index]')
      let current = 0
      for (const node of nodes) {
        if (node.getBoundingClientRect().bottom > top + 10) {
          current = Number(node.dataset.pageIndex)
          break
        }
      }
      setPage((value) => (value === current ? value : current))
    })
  }, [])

  useEffect(() => {
    return () => {
      if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current)
    }
  }, [])

  /* ---------- Teclado ---------- */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const targetElement = event.target as HTMLElement | null
      if (targetElement?.closest('input, select, textarea, [contenteditable="true"]')) return

      if (event.key === 'Escape') {
        event.preventDefault()
        if (fullscreenRef.current) {
          void window.mangaAPI.setFullscreen(false)
        } else {
          handleClose()
        }
        return
      }
      if (event.key === 'f' || event.key === 'F') {
        event.preventDefault()
        toggleFullscreen()
        return
      }
      if (event.key === '+' || event.key === '=') {
        event.preventDefault()
        zoomIn()
        return
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault()
        zoomOut()
        return
      }
      if (event.key === '0') {
        event.preventDefault()
        setZoom(1)
        return
      }

      if (mode === 'horizontal') {
        // Modo manga: se lee de derecha a izquierda.
        if (event.key === 'ArrowLeft' || event.key === 'PageDown' || event.key === ' ') {
          event.preventDefault()
          goNext()
        } else if (event.key === 'ArrowRight' || event.key === 'PageUp') {
          event.preventDefault()
          goPrevious()
        } else if (event.key === 'Home') {
          event.preventDefault()
          setFlip(null)
          setPage(0)
        } else if (event.key === 'End') {
          event.preventDefault()
          setFlip(null)
          setPage(lastPageStart)
        }
        return
      }

      const scroller = vScrollRef.current
      if (!scroller) return
      const distance = Math.max(160, scroller.clientHeight * 0.85)
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        scroller.scrollBy({ top: 90, behavior: 'smooth' })
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        scroller.scrollBy({ top: -90, behavior: 'smooth' })
      } else if (event.key === 'PageDown' || event.key === ' ') {
        event.preventDefault()
        scroller.scrollBy({ top: distance, behavior: 'smooth' })
      } else if (event.key === 'PageUp') {
        event.preventDefault()
        scroller.scrollBy({ top: -distance, behavior: 'smooth' })
      } else if (event.key === 'Home') {
        event.preventDefault()
        scroller.scrollTo({ top: 0, behavior: 'smooth' })
      } else if (event.key === 'End') {
        event.preventDefault()
        scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [goNext, goPrevious, handleClose, lastPageStart, mode, toggleFullscreen, zoomIn, zoomOut])

  /* ---------- Render ---------- */

  const canPrevious = page > 0 || previousChapterId !== null
  const canNext = visibleLast < total - 1 || nextChapterId !== null
  const zoomPercent = Math.round(zoom * 100)
  const sliderFill = total <= 1 ? 100 : (visibleLast / (total - 1)) * 100

  return (
    <div className="reader" onMouseMove={revealUi}>
      <div
        className={`reader-top ${uiVisible ? '' : 'is-hidden'}`}
        onMouseEnter={() => holdControls(true)}
        onMouseLeave={() => holdControls(false)}
        onFocusCapture={() => holdControls(true)}
        onBlurCapture={() => holdControls(false)}
      >
        <button className="reader-back" onClick={handleClose} aria-label="Volver a la biblioteca" title="Volver">
          <ArrowLeft size={17} />
        </button>

        <div className="reader-meta">
          <div className="reader-title" title={manga.title}>
            {manga.title}
          </div>
          {manga.chapters.length > 1 ? (
            <div className="chapter-select-wrap">
              <select
                className="chapter-select"
                value={chapterId}
                onChange={(event) => {
                  if (event.target.value !== chapterId) switchChapter(event.target.value, 0)
                }}
                aria-label="Seleccionar capítulo"
              >
                {manga.chapters.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </div>
          ) : (
            <span className="chapter-label">{chapter?.title ?? manga.chapters[0]?.title}</span>
          )}
        </div>

        <div className="reader-controls">
          <button
            className="reader-icon-button"
            onClick={() => void updateSettings({ readingMode: mode === 'vertical' ? 'horizontal' : 'vertical' })}
            title={mode === 'vertical' ? 'Cambiar a modo manga' : 'Cambiar a modo vertical'}
            aria-label={mode === 'vertical' ? 'Cambiar a modo manga' : 'Cambiar a modo vertical'}
          >
            {mode === 'vertical' ? <Rows3 size={16} /> : <GalleryHorizontal size={16} />}
          </button>
          <span className="reader-divider" />
          <button
            className="reader-icon-button"
            onClick={zoomOut}
            disabled={zoom <= ZOOM_MIN}
            title="Reducir zoom"
            aria-label="Reducir zoom"
          >
            <ZoomOut size={16} />
          </button>
          <button className="zoom-value" onClick={() => setZoom(1)} title="Restablecer zoom (100%)">
            {zoomPercent}%
          </button>
          <button
            className="reader-icon-button"
            onClick={zoomIn}
            disabled={zoom >= ZOOM_MAX}
            title="Aumentar zoom"
            aria-label="Aumentar zoom"
          >
            <ZoomIn size={16} />
          </button>
          <button
            className="reader-icon-button"
            onClick={() => setZoom(1)}
            title="Ajustar (100%)"
            aria-label="Ajustar zoom"
          >
            <RotateCcw size={15} />
          </button>
          <span className="reader-divider" />
          <button
            className="reader-icon-button"
            onClick={toggleFullscreen}
            title={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            aria-label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          >
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
        </div>
      </div>

      <div className="reader-stage" ref={stageRef}>
        {loading ? (
          <div className="image-loading">
            <span className="spinner" />
          </div>
        ) : loadError ? (
          <div className="image-error">
            <ImageOff size={30} strokeWidth={1.4} />
            <span>{loadError}</span>
            <button className="button button-secondary" onClick={handleClose} style={{ marginTop: 8 }}>
              Volver a la biblioteca
            </button>
          </div>
        ) : chapter ? (
          mode === 'vertical' ? (
            <div
              className="v-scroll"
              ref={vScrollRef}
              onScroll={handleVerticalScroll}
              tabIndex={0}
              aria-label="Páginas del capítulo"
            >
              <div
                className="v-pages"
                style={
                  verticalPagesWidth || verticalShift !== 0
                    ? {
                        width: verticalPagesWidth ? `${verticalPagesWidth}px` : undefined,
                        transform:
                          verticalShift !== 0 ? `translateX(${verticalShift}px)` : undefined
                      }
                    : undefined
                }
              >
                {chapter.pages.map((item, index) => (
                  <div className="v-page" data-page-index={index} key={index}>
                    <img
                      src={pageUrl(index)}
                      alt={`Página ${index + 1}`}
                      loading={index === page ? 'eager' : 'lazy'}
                      decoding="async"
                      draggable={false}
                      style={{ aspectRatio: `${item.width} / ${item.height}` }}
                    />
                  </div>
                ))}
              </div>

              <div className="end-card">
                <h3>Fin del capítulo</h3>
                <p>{chapter.title}</p>
                <div className="end-card-actions">
                  <button className="button button-secondary" onClick={() => jumpToPage(0)}>
                    Volver al inicio
                  </button>
                  {nextChapterId ? (
                    <button
                      className="button button-primary"
                      onClick={() => switchChapter(nextChapterId, 0)}
                    >
                      Siguiente capítulo
                    </button>
                  ) : (
                    <button className="button button-primary" onClick={handleClose}>
                      Volver a la biblioteca
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="h-scroll" ref={hScrollRef}>
                <div className={`h-spread${isSpread ? ' is-spread' : ''}`}>
                  {isSpread ? (
                    <div className="h-slot h-slot-left">
                      {hasLeftPage && leftPage !== null && leftSize ? (
                        <img
                          className="h-image is-left"
                          src={pageUrl(leftPage)}
                          alt={`Página ${leftPage + 1}`}
                          draggable={false}
                          style={{ width: leftSize.width, height: leftSize.height }}
                        />
                      ) : rightSize ? (
                        <span
                          className="h-page-spacer"
                          style={{ width: rightSize.width, height: rightSize.height }}
                          aria-hidden="true"
                        />
                      ) : null}
                    </div>
                  ) : null}

                  <div className="h-slot h-slot-right">
                    {rightSize ? (
                      <img
                        className="h-image is-right"
                        src={pageUrl(rightPage)}
                        alt={`Página ${rightPage + 1}`}
                        draggable={false}
                        style={{
                          width: rightSize.width,
                          height: rightSize.height,
                          opacity: imageState === 'error' ? 0 : 1
                        }}
                        onLoad={() => setImageState('ready')}
                        onError={() => setImageState('error')}
                      />
                    ) : null}

                    {flip ? (
                      <div
                        key={flip.id}
                        className={`manga-leaf is-${flip.direction}`}
                        aria-hidden="true"
                        onAnimationEnd={(event) => {
                          if (event.target === event.currentTarget) setFlip(null)
                        }}
                      >
                        <div className="manga-leaf-face is-front">
                          {hasLeafFront && leafFrontPage !== null ? (
                            <img src={pageUrl(leafFrontPage)} alt="" draggable={false} />
                          ) : null}
                        </div>
                        <div className="manga-leaf-face is-back">
                          {hasLeafBack && leafBackPage !== null ? (
                            <img src={pageUrl(leafBackPage)} alt="" draggable={false} />
                          ) : null}
                        </div>
                        <span className="manga-leaf-shade" />
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {flip === null && imageState === 'loading' ? (
                <div className="image-loading">
                  <span className="spinner" />
                </div>
              ) : imageState === 'error' ? (
                <div className="image-error">
                  <ImageOff size={30} strokeWidth={1.4} />
                  <span>No se pudo cargar esta página.</span>
                </div>
              ) : null}

              {zoom === 1 ? (
                <>
                  <div className="h-nav-zone left">
                    <button
                      className="h-nav-button"
                      onClick={goNext}
                      disabled={!canNext}
                      aria-label="Página siguiente"
                      title="Página siguiente (se lee de derecha a izquierda)"
                    >
                      <ChevronLeft size={22} />
                    </button>
                  </div>
                  <div className="h-nav-zone right">
                    <button
                      className="h-nav-button"
                      onClick={goPrevious}
                      disabled={!canPrevious}
                      aria-label="Página anterior"
                      title="Página anterior (se lee de derecha a izquierda)"
                    >
                      <ChevronRight size={22} />
                    </button>
                  </div>
                </>
              ) : null}
            </>
          )
        ) : null}
      </div>

      <div
        className={`reader-bottom ${uiVisible ? '' : 'is-hidden'}`}
        onMouseEnter={() => holdControls(true)}
        onMouseLeave={() => holdControls(false)}
        onFocusCapture={() => holdControls(true)}
        onBlurCapture={() => holdControls(false)}
      >
        <span className="page-counter">
          {total > 0 ? formatPageRange(page, total, isSpread) : '—'}
        </span>
        <input
          className="page-slider"
          type="range"
          min={1}
          max={Math.max(1, total)}
          value={total > 0 ? page + 1 : 1}
          onChange={(event) => jumpToPage(Number(event.target.value) - 1)}
          style={{ '--fill': `${sliderFill}%` } as CSSProperties}
          disabled={total === 0}
          aria-label="Ir a página"
        />
        <span className="chapter-indicator">
          Cap. {chapterIndex + 1} de {manga.chapters.length}
        </span>
      </div>
    </div>
  )
}
