"use client"

import { forwardRef, useContext, useEffect, useImperativeHandle, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { FlyerBrandContext, type LayoutProps, type SlidePage } from "@/components/post-wizard/flyer-layouts"
import { LAYOUT_COMPONENTS } from "@/components/post-wizard/flyer-covers"
import { DESIGN_COMPONENTS, SwipeCue } from "@/components/post-wizard/flyer-designs"
import { readPhoto } from "@/lib/flyer-photo"
import type { FlyerTemplate, SlideDesign } from "@/lib/types"

const BASE_DIMS: Record<FlyerTemplate["aspectRatio"], { w: number; h: number }> = {
  "1:1":  { w: 540, h: 540 },   // → 1080×1080 at pixelRatio 2 (Instagram square)
  "4:5":  { w: 540, h: 675 },   // → 1080×1350 at pixelRatio 2 (Instagram portrait)
  "9:16": { w: 540, h: 960 },   // → 1080×1920 at pixelRatio 2 (Stories/Reels)
  "16:9": { w: 600, h: 338 },   // → 1200×675  at pixelRatio 2 (X/Twitter)
}

// ─── Public handle ────────────────────────────────────────────────────────────
export interface FlyerCanvasHandle {
  downloadImage: (filename?: string) => Promise<void>
  captureAsFile: (filename?: string) => Promise<File | null>
}

interface FlyerCanvasProps {
  template: FlyerTemplate
  imageUrl?: string | null
  text?: string | null
  subtext?: string | null
  logoUrl?: string | null
  fontFamily?: string
  headlineColor?: string
  accentColor?: string
  categoryLabel?: string
  hideTag?: boolean
  hideHeadline?: boolean
  hideSubtext?: boolean
  hideLogo?: boolean
  /** Replaces the photo template with one of the slide designs */
  design?: SlideDesign
  /** Where this picture sits in a set */
  page?: SlidePage
  previewMode?: boolean
  clipHeight?: number
  enableDownload?: boolean
  className?: string
}

export const FlyerCanvas = forwardRef<FlyerCanvasHandle, FlyerCanvasProps>(function FlyerCanvas(
  { template, imageUrl, text, subtext, logoUrl, fontFamily, headlineColor, accentColor, categoryLabel, hideTag, hideHeadline, hideSubtext, hideLogo, design, page, previewMode=false, clipHeight, enableDownload=false, className },
  ref
) {
  const brand = useContext(FlyerBrandContext)
  const containerRef = useRef<HTMLDivElement>(null)
  const nativeRef    = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(0)

  useEffect(() => {
    if (!containerRef.current) return
    setContainerWidth(containerRef.current.getBoundingClientRect().width)
    const ro = new ResizeObserver(([e]) => setContainerWidth(e.contentRect.width))
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [])

  const captureDataUrl = async (): Promise<string> => {
    const source = nativeRef.current
    if (!source) throw new Error("[FlyerCanvas] enableDownload prop must be true")
    const { w: bW, h: bH } = BASE_DIMS[template.aspectRatio]
    // A post sent right after its photo was added must not miss the glass or the cutout
    if (imageUrl) {
      await readPhoto(imageUrl)
      await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    }

    // The Dialog uses CSS transform (-translate-x-1/2 -translate-y-1/2) which makes
    // position:fixed children position relative to the dialog, not the viewport.
    // We clone the rendered HTML and mount it directly on document.body to escape
    // the transform containment, then capture it there.
    const temp = document.createElement("div")
    // Position off the left edge at opacity:1 so html-to-image captures at full fidelity.
    // (opacity tricks bake into the output; left:-9999 on body-level is safe since there
    // is no transform ancestor to distort it like there is inside the Dialog.)
    temp.style.cssText = `position:fixed;left:-${bW + 100}px;top:0;width:${bW}px;height:${bH}px;z-index:99999;pointer-events:none;overflow:hidden;`
    temp.innerHTML = source.innerHTML
    document.body.appendChild(temp)

    // Wait for images inside the cloned node to fully load
    await Promise.all(
      Array.from(temp.querySelectorAll("img")).map(
        (img) => img.complete
          ? Promise.resolve()
          : new Promise<void>(r => { img.onload = () => r(); img.onerror = () => r() })
      )
    )

    // Move into viewport right before capture — html-to-image needs the element
    // to be composited by the browser (off-screen elements may not be painted).
    // Briefly visible at top-left; removed immediately after capture.
    temp.style.left = "0px"
    await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    // Exporting before the web fonts arrive would bake the fallback into the PNG.
    await document.fonts.ready

    try {
      const { toPng } = await import("html-to-image")
      return await toPng(temp, { width: bW, height: bH, pixelRatio: 2 })
    } finally {
      document.body.removeChild(temp)
    }
  }

  useImperativeHandle(ref, () => ({
    async downloadImage(filename = "flyer.png") {
      try {
        const dataUrl = await captureDataUrl()
        const link = document.createElement("a")
        link.download = filename
        link.href = dataUrl
        link.click()
      } catch (err) {
        console.error("[FlyerCanvas] download error:", err)
        throw err
      }
    },
    async captureAsFile(filename = "flyer.png"): Promise<File | null> {
      try {
        const dataUrl = await captureDataUrl()
        const res = await fetch(dataUrl)
        const blob = await res.blob()
        return new File([blob], filename, { type: "image/png" })
      } catch (err) {
        console.error("[FlyerCanvas] capture error:", err)
        return null
      }
    },
  }), [template.aspectRatio, imageUrl])

  const { w: baseW, h: baseH } = BASE_DIMS[template.aspectRatio]
  const scale         = containerWidth > 0 ? containerWidth / baseW : 0
  const naturalHeight = baseH * scale

  const clipped    = clipHeight !== undefined && clipHeight < naturalHeight
  let topOffset    = 0
  if (clipped && clipHeight !== undefined) {
    const anchor = template.previewAnchor ?? "bottom"
    if (anchor === "bottom")      topOffset = naturalHeight - clipHeight
    else if (anchor === "center") topOffset = (naturalHeight - clipHeight) / 2
  }
  const containerHeight = clipped && clipHeight !== undefined ? clipHeight : naturalHeight

  const displayText = previewMode ? (template.demoText ?? "Your headline goes here") : (text ?? "")

  const Renderer = LAYOUT_COMPONENTS[template.layout]
  if (!Renderer) return null

  const rendererProps: LayoutProps = {
    w: baseW, h: baseH,
    imageUrl: imageUrl ?? (previewMode ? template.demoImage : null), text: displayText,
    subtext: subtext ?? (previewMode ? template.demoSubtext : undefined),
    template, fontFamily: fontFamily ?? brand.font, headlineColor, accentColor: accentColor ?? (brand.color || undefined), categoryLabel, logoUrl,
    hideTag, hideHeadline, hideSubtext, hideLogo, page,
  }

  const Design = design && DESIGN_COMPONENTS[design.layout]
  const picture = Design ? <Design {...rendererProps} design={design} /> : (
    <>
      <Renderer {...rendererProps} />
      {page?.swipe && page.index === 0 && page.total > 1 && (
        <SwipeCue w={baseW} h={baseH} flipped={template.flipped} accent={rendererProps.accentColor ?? template.accentColor} />
      )}
    </>
  )

  return (
    <>
      <div
        ref={containerRef}
        className={cn("relative overflow-hidden w-full", className)}
        style={{ height: containerWidth > 0 ? containerHeight : undefined, minHeight: containerWidth > 0 ? undefined : "6rem" }}
      >
        {containerWidth > 0 && (
          <div style={{ position:"absolute", top:-topOffset, left:0, width:baseW, height:baseH, transform:`scale(${scale})`, transformOrigin:"top left" }}>
            {picture}
          </div>
        )}
      </div>

      {/* Off-screen full-size node for PNG export */}
      {enableDownload && (
        <div
          ref={nativeRef}
          aria-hidden="true"
          style={{ position:"fixed", left:-9999, top:0, width:baseW, height:baseH, pointerEvents:"none" }}
        >
          {picture}
        </div>
      )}
    </>
  )
})
