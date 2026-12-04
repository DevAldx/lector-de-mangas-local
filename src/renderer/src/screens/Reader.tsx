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
import { clamp, formatPage } from '../lib/format'
import { errorMessage } from '../lib/errors'
import { useLibrary } from '../state/LibraryProvider'
import { useToast } from '../state/ToastProvider'
import type { ReaderTarget } from '../types'

interface ReaderProps {
  manga: Manga
  target: ReaderTarget
  onClose: () => void
  onFullscreenChange: (fullscreen: boolean) => void
}

const ZOOM_MIN = 0.5
const ZOOM_MAX = 3
const ZOOM_STEP = 0.1
const UI_HIDE_DELAY = 2600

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

  const entryPageRef = useRef<number | 'last'>(target.page)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const holdUi = useRef(false)
  const fullscreenRef = useRef(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const hScrollRef = useRef<HTMLDivElement>(null)
  const vScrollRef = useRef<HTMLDivElement>(null)
  const scrollRaf = useRef(0)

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

  const pageMeta = chapter?.pages[page]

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
    queueProgress(manga.id, chapterId, clamp(page, 0, chapter.pages.length - 1))
  }, [chapter, chapterId, page, manga.id, queueProgress])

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

  useLayoutEffect(() => {
    if (mode !== 'vertical') return
    const element = vScrollRef.current
    if (!element) return
    const update = () => setVerticalWidth(element.clientWidth)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [mode])

  const displaySize = useMemo(() => {
    if (!pageMeta || stageSize.width <= 0 || stageSize.height <= 0) return null
    const fit = Math.min(stageSize.width / pageMeta.width, stageSize.height / pageMeta.height)
    return {
      width: Math.max(1, Math.floor(pageMeta.width * fit * zoom)),
      height: Math.max(1, Math.floor(pageMeta.height * fit * zoom))
    }
  }, [pageMeta, stageSize, zoom])

  const verticalPagesWidth = verticalWidth > 0
    ? Math.round(Math.min(verticalWidth, 980) * zoom)
    : undefined

  /* ---------- Cambio de página / capítulo ---------- */

  const switchChapter = useCallback((nextId: string, startPage: number | 'last') => {
    entryPageRef.current = startPage
    setChapter(null)
    setLoadError(null)
    setLoading(true)
    setChapterId(nextId)
  }, [])

  const goNext = useCallback(() => {
    if (page < total - 1) {
      setPage(page + 1)
    } else if (nextChapterId) {
      switchChapter(nextChapterId, 0)
    } else {
      showToast('Has llegado al final del manga.', 'info')
    }
  }, [nextChapterId, page, showToast, switchChapter, total])

  const goPrevious = useCallback(() => {
    if (page > 0) {
      setPage(page - 1)
    } else if (previousChapterId) {
      switchChapter(previousChapterId, 'last')
    }
  }, [page, previousChapterId, switchChapter])

  const zoomIn = useCallback(() => {
    setZoom((value) => Math.min(ZOOM_MAX, Math.round((value + ZOOM_STEP) * 10) / 10))
  }, [])

  const zoomOut = useCallback(() => {
    setZoom((value) => Math.max(ZOOM_MIN, Math.round((value - ZOOM_STEP) * 10) / 10))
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
      const next = clamp(index, 0, Math.max(0, chapter.pages.length - 1))
      setPage(next)
      if (mode === 'vertical') scrollToPage(next)
    },
    [chapter, mode, scrollToPage]
  )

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

  // Reiniciar el desplazamiento horizontal al cambiar de página.
  useLayoutEffect(() => {
    if (mode !== 'horizontal') return
    hScrollRef.current?.scrollTo({ top: 0, left: 0 })
  }, [page, chapterId, mode])

  // Estado de la imagen horizontal.
  useEffect(() => {
    setImageState('loading')
  }, [chapterId, page])

  // Precargar páginas contiguas.
  useEffect(() => {
    if (mode !== 'horizontal' || !chapter) return
    for (const offset of [-1, 1]) {
      const index = page + offset
      if (index < 0 || index >= chapter.pages.length) continue
      const image = new Image()
      image.src = pageUrl(index)
    }
  }, [mode, chapter, page, pageUrl])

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
        if (event.key === 'ArrowRight' || event.key === 'PageDown' || event.key === ' ') {
          event.preventDefault()
          goNext()
        } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
          event.preventDefault()
          goPrevious()
        } else if (event.key === 'Home') {
          event.preventDefault()
          setPage(0)
        } else if (event.key === 'End') {
          event.preventDefault()
          setPage(Math.max(0, total - 1))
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
  }, [goNext, goPrevious, handleClose, mode, toggleFullscreen, total, zoomIn, zoomOut])

  /* ---------- Render ---------- */

  const canPrevious = page > 0 || previousChapterId !== null
  const canNext = page < total - 1 || nextChapterId !== null
  const zoomPercent = Math.round(zoom * 100)
  const sliderFill = total <= 1 ? 100 : (page / (total - 1)) * 100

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
            title={mode === 'vertical' ? 'Cambiar a modo horizontal' : 'Cambiar a modo vertical'}
            aria-label={mode === 'vertical' ? 'Cambiar a modo horizontal' : 'Cambiar a modo vertical'}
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
                style={verticalPagesWidth ? { width: `${verticalPagesWidth}px` } : undefined}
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
                {displaySize ? (
                  <img
                    className="h-image"
                    src={pageUrl(page)}
                    alt={`Página ${page + 1}`}
                    draggable={false}
                    style={{
                      width: displaySize.width,
                      height: displaySize.height,
                      opacity: imageState === 'error' ? 0 : 1
                    }}
                    onLoad={() => setImageState('ready')}
                    onError={() => setImageState('error')}
                  />
                ) : null}
              </div>

              {imageState === 'loading' ? (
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
                      onClick={goPrevious}
                      disabled={!canPrevious}
                      aria-label="Página anterior"
                    >
                      <ChevronLeft size={22} />
                    </button>
                  </div>
                  <div className="h-nav-zone right">
                    <button
                      className="h-nav-button"
                      onClick={goNext}
                      disabled={!canNext}
                      aria-label="Página siguiente"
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
        <span className="page-counter">{total > 0 ? formatPage(page, total) : '—'}</span>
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
