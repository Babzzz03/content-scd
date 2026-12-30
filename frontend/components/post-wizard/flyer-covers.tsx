"use client"

import type { ComponentType, CSSProperties, ReactNode } from "react"
import { Backdrop, Brand, FitText, FramedPhoto, PHOTO_LAYOUTS, Subtext, resolve, tagText, type LayoutProps } from "@/components/post-wizard/flyer-layouts"
import { AuraShapes, BauhausTiles, Corners, GlassShapes, GridShapes, MinimalShapes, NeonShapes, Pane, PopSeams, RetroStripes, ScrapShapes, SeamDot, SoftShapes, Starburst, Tape, raised, retroBands, tube } from "@/components/post-wizard/flyer-shapes"
import { FLYER_FONT } from "@/lib/flyer-fonts"
import { usePhotoInfo } from "@/lib/flyer-photo"
import { INK, PAPER, alpha, legibleOn, mix, readableOn, shiftHue } from "@/lib/flyer-color"
import type { FlyerLayout } from "@/lib/types"

// Covers for the premium styles. Each one opens a set whose other slides are
// drawn by the theme of the same name in flyer-designs.tsx.
// Inline styles only, for the same reason as flyer-layouts.tsx.

const page = (w: number, h: number, background: string): CSSProperties => ({ width: w, height: h, position: "relative", overflow: "hidden", background })

/** Photo above the words, or beside them on a wide picture. Flipped swaps the two. */
function Stack({ wide, flipped, pad, gap = 22, header, photo, children }: { wide: boolean; flipped?: boolean; pad: string; gap?: number; header: ReactNode; photo: ReactNode; children: ReactNode }) {
  return (
    <div style={{ position: "absolute", inset: 0, padding: pad, display: "flex", flexDirection: "column", gap }}>
      {header}
      <div style={{ flex: "1 1 0", minHeight: 0, display: "flex", flexDirection: wide ? (flipped ? "row" : "row-reverse") : flipped ? "column-reverse" : "column", gap }}>
        <div style={{ position: "relative", flex: "1 1 0", minHeight: 0, minWidth: 0 }}>{photo}</div>
        <div style={{ flexShrink: 0, width: wide ? "54%" : "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: 14, position: "relative" }}>{children}</div>
      </div>
    </div>
  )
}

const row: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, minHeight: 34, flexShrink: 0, position: "relative" }

// ─── Aura ─────────────────────────────────────────────────────────────────────
function Aura(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#07070d", 0.92)
  const orb = shiftHue(accent, 34)
  return (
    <div style={page(w, h, bg)}>
      <AuraShapes w={w} h={h} accent={accent} bg={bg} ink={PAPER} strong={accent} page={p.page} />
      <Stack wide={wide} flipped={p.template.flipped} pad={`${34 + safe}px 36px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, color: PAPER, background: alpha(PAPER, 0.1), border: `1.5px solid ${alpha(PAPER, 0.24)}`, borderRadius: 100, padding: "10px 16px" }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={PAPER} />
        </div>
      } photo={imageUrl ? (
        <FramedPhoto src={imageUrl} accent={accent} frame={{ borderRadius: 34, border: `1.5px solid ${alpha(PAPER, 0.34)}`, boxShadow: `0 0 90px ${alpha(accent, 0.65)}` }} />
      ) : (
        <div style={{ position: "absolute", left: "50%", top: "50%", width: 270, height: 270, marginLeft: -135, marginTop: -135, borderRadius: "50%", background: `radial-gradient(circle at 34% 26%, ${mix(orb, PAPER, 0.75)} 0%, ${orb} 26%, ${accent} 56%, ${mix(accent, INK, 0.72)} 100%)`, boxShadow: `0 0 120px ${alpha(accent, 0.8)}` }} />
      )}>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.27)} max={wide ? 50 : 68} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.grotesque, fontWeight: 600, lineHeight: 1.02, letterSpacing: "-.04em" }}>{title}</FitText>}
        <Subtext color="rgba(255,255,255,.84)" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

// ─── Luxe ─────────────────────────────────────────────────────────────────────
function Luxe(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#100d0b", 0.9)
  const gold = legibleOn(accent, bg)
  const line = `1.5px solid ${alpha(gold, 0.6)}`
  const archW = wide ? 200 : Math.min(300, w * 0.55)
  const arch = `${archW}px ${archW}px 0 0`
  const joinsNext = p.page?.swipe && p.page.total > 1
  return (
    <div style={page(w, h, bg)}>
      <div style={{ position: "absolute", inset: 15, right: joinsNext ? -4 : 15, border: line }} />
      <Stack wide={wide} flipped={p.template.flipped} gap={20} pad={`${34 + safe}px 36px ${36 + safe}px`} header={
        <div style={{ ...row, justifyContent: "center" }}><Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={PAPER} /></div>
      } photo={
        <>
          <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: archW + 30, marginLeft: -(archW + 30) / 2, border: line, borderBottom: "none", borderRadius: arch }} />
          <FramedPhoto src={imageUrl} accent={accent} style={{ left: "50%", right: "auto", top: 15, width: archW, marginLeft: -archW / 2 }} frame={{ borderRadius: arch }} />
        </>
      }>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
          {tag && <span style={{ ...tagText, color: gold, letterSpacing: ".22em", fontWeight: 700 }}>{tag}</span>}
          {title && <FitText maxH={h * (wide ? 0.42 : 0.25)} max={wide ? 48 : 68} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.serif, fontWeight: 400, lineHeight: 1.02, letterSpacing: "-.015em" }}>{title}</FitText>}
          <Subtext color="rgba(255,255,255,.8)" size={17}>{sub}</Subtext>
        </div>
      </Stack>
    </div>
  )
}

// ─── Paper cut ────────────────────────────────────────────────────────────────
function Cutout(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#fdf6ea", 0.94)
  const second = shiftHue(accent, 38)
  const sheet = (inset: string, color: string, radius: string, turn: number): CSSProperties => ({ position: "absolute", inset, background: color, borderRadius: radius, transform: `rotate(${turn}deg)`, boxShadow: `0 9px 0 ${alpha(INK, 0.08)}` })
  return (
    <div style={page(w, h, bg)}>
      <Stack wide={wide} flipped={p.template.flipped} pad={`${32 + safe}px 36px ${34 + safe}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, background: accent, color: readableOn(accent), borderRadius: 100, padding: "11px 17px" }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={
        <>
          <div style={sheet("0 2% 4% 8%", mix(second, PAPER, 0.42), "46% 54% 58% 42% / 52% 44% 56% 48%", 7)} />
          <div style={sheet("3% 8% 0 2%", accent, "56% 44% 42% 58% / 44% 56% 44% 56%", -5)} />
          <FramedPhoto src={imageUrl} accent={accent} style={{ inset: "5% 9% 6% 9%" }} frame={{ borderRadius: "54% 46% 48% 52% / 48% 54% 46% 52%" }} />
        </>
      }>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.28)} max={wide ? 48 : 68} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.display, fontWeight: 400, lineHeight: 1.02, letterSpacing: "-.015em" }}>{title}</FitText>}
        <Subtext color="#4d4a45" size={18}>{sub}</Subtext>
      </Stack>
      {p.page?.swipe && p.page.total > 1 && <SeamDot w={w} h={h} accent={accent} />}
    </div>
  )
}

// ─── Swiss grid ───────────────────────────────────────────────────────────────
function Swiss(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const pad = 36
  const column = (w - pad * 2) / 4
  return (
    <div style={page(w, h, "#f3f2ee")}>
      {[0, 1, 2, 3, 4].map((i) => <span key={i} style={{ position: "absolute", left: pad + column * i, top: 0, bottom: 0, width: 1, background: alpha(INK, 0.1) }} />)}
      <Stack wide={wide} flipped={p.template.flipped} pad={`${30 + safe}px ${pad}px ${34 + safe}px`} header={
        <div style={row}>
          <span style={{ ...tagText, color: INK, fontSize: 16, letterSpacing: "-.01em", textTransform: "none" }}>{tag}</span>
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={wide ? <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}><Backdrop src={imageUrl} accent={accent} /></div> : (
        <>
          <div style={{ position: "absolute", left: column, right: -pad, top: 0, bottom: 0, overflow: "hidden" }}><Backdrop src={imageUrl} accent={accent} /></div>
          <div style={{ position: "absolute", left: -pad, width: column + pad, bottom: 0, height: "46%", background: accent }} />
        </>
      )}>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.32)} max={wide ? 52 : 82} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.wide, fontWeight: 800, lineHeight: 0.98, letterSpacing: "-.035em", wordSpacing: ".05em" }}>{title}</FitText>}
        {sub && (
          <div style={{ borderTop: `2px solid ${INK}`, paddingTop: 12 }}>
            <Subtext color="#3b3d42" size={17}>{sub}</Subtext>
          </div>
        )}
      </Stack>
    </div>
  )
}

// ─── Sticker pop ──────────────────────────────────────────────────────────────
function Pop(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const edge = `4px solid ${INK}`
  return (
    <div style={page(w, h, accent)}>
      <Stack wide={wide} flipped={p.template.flipped} gap={18} pad={`${32 + safe}px 34px ${36 + safe}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, background: PAPER, color: INK, border: `3px solid ${INK}`, borderRadius: 100, padding: "10px 15px" }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={readableOn(accent)} />
        </div>
      } photo={
        <>
          <FramedPhoto src={imageUrl} accent={accent} style={{ inset: `4px 14px ${p.template.flipped ? 4 : -26}px 14px`, transform: "rotate(-2.5deg)" }} frame={{ border: edge, borderRadius: 26, boxShadow: `9px 9px 0 ${INK}`, background: INK }} />
          <Starburst size={104} color={mix(shiftHue(accent, 160), PAPER, 0.25)} style={{ left: -14, bottom: 6 }} />
        </>
      }>
        <div style={{ background: PAPER, border: edge, borderRadius: 24, padding: "22px 24px 20px", boxShadow: `7px 7px 0 ${INK}`, display: "flex", flexDirection: "column", gap: 10 }}>
          {title && <FitText maxH={h * (wide ? 0.4 : 0.24)} max={wide ? 40 : 56} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.wide, fontWeight: 900, fontStretch: "112%", lineHeight: 1, letterSpacing: "-.04em" }}>{title}</FitText>}
          <Subtext color="#33353a" size={17}>{sub}</Subtext>
        </div>
      </Stack>
      <PopSeams w={w} h={h} accent={accent} page={p.page} />
    </div>
  )
}

// ─── Glass ────────────────────────────────────────────────────────────────────
function Glass(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const { isCutout, stance, frost } = usePhotoInfo(imageUrl)
  const flipped = !!p.template.flipped
  const inset = 24
  const top = inset + safe
  // Header first, so a flipped panel starts below it
  const edge = flipped ? { top: top + 58 } : { bottom: top }
  const isPhoto = imageUrl && !isCutout
  const border = 1.5
  const chip: CSSProperties = { ...tagText, color: INK, background: alpha(PAPER, 0.72), border: `${border}px solid ${alpha(PAPER, 0.9)}`, borderRadius: 100, padding: "11px 17px" }
  return (
    <div style={page(w, h, mix(accent, PAPER, 0.8))}>
      {isPhoto ? <Backdrop src={imageUrl} accent={accent} /> : <GlassShapes w={w} h={h} accent={accent} bg={PAPER} ink={INK} strong={accent} page={p.page} quiet />}
      {!isPhoto && (
        <>
          <Pane style={{ left: "16%", top: h * (flipped ? 0.5 : 0.13), width: h * 0.4, height: h * 0.4, borderRadius: "50%" }} />
          <Pane style={{ left: "60%", top: h * (flipped ? 0.68 : 0.33), width: h * 0.17, height: h * 0.17, borderRadius: "50%" }} />
        </>
      )}
      {imageUrl && isCutout && <img src={imageUrl} alt="" style={{ position: "absolute", left: "8%", width: "84%", ...(flipped ? { top: "54%", height: "46%" } : { top: "11%", height: "57%" }), objectFit: "contain", objectPosition: stance }} />}
      <div style={{ ...row, position: "absolute", left: inset, right: inset, top }}>
        {tag ? <span style={chip}>{tag}</span> : <span />}
        <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={isPhoto ? PAPER : INK} />
      </div>
      {(title || sub) && (
        <div style={{ position: "absolute", left: inset, ...(wide ? { width: w * 0.56 } : { right: inset }), ...edge, borderRadius: 30, overflow: "hidden", border: `${border}px solid ${alpha(PAPER, 0.85)}`, boxShadow: `0 20px 50px ${alpha(INK, 0.22)}` }}>
          {/* The blurred copy lies exactly over the photo, so the panel looks see-through */}
          {isPhoto && frost && <img src={frost} alt="" style={{ position: "absolute", left: -inset - border, width: w, maxWidth: "none", height: h, ...(flipped ? { top: -(edge.top ?? 0) - border } : { bottom: -top - border }), objectFit: "cover", objectPosition: "50% 30%" }} />}
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, ${alpha(PAPER, imageUrl && isCutout ? 0.94 : 0.8)} 0%, ${alpha(PAPER, isPhoto ? 0.58 : imageUrl ? 0.82 : 0.46)} 100%)` }} />
          <div style={{ position: "relative", padding: "28px 28px 26px", display: "flex", flexDirection: "column", gap: 12 }}>
            {title && <FitText maxH={h * (wide ? 0.42 : 0.27)} max={wide ? 42 : 56} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.sans, fontWeight: 700, lineHeight: 1.06, letterSpacing: "-.04em" }}>{title}</FitText>}
            <Subtext color="#2b2f3a" size={18}>{sub}</Subtext>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Soft 3D ──────────────────────────────────────────────────────────────────
function Soft(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#e9ebf0", 0.87)
  return (
    <div style={page(w, h, bg)}>
      <SoftShapes w={w} h={h} accent={accent} bg={bg} ink={INK} strong={accent} page={p.page} quiet />
      <Stack wide={wide} flipped={p.template.flipped} gap={28} pad={`${34 + safe}px 38px ${38 + safe}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, color: INK, background: bg, borderRadius: 100, padding: "13px 19px", boxShadow: raised(5) }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={
        <>
          <div style={{ position: "absolute", inset: 0, borderRadius: 44, background: bg, boxShadow: raised(13) }} />
          <FramedPhoto src={imageUrl} accent={accent} style={{ inset: 16 }} frame={{ borderRadius: 30, boxShadow: `inset 0 0 0 1px ${alpha(INK, 0.05)}` }} />
        </>
      }>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.27)} max={wide ? 46 : 62} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.grotesque, fontWeight: 700, lineHeight: 1.04, letterSpacing: "-.035em" }}>{title}</FitText>}
        <Subtext color="#454a55" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

// ─── Minimal ──────────────────────────────────────────────────────────────────
function Minimal(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  return (
    <div style={page(w, h, "#fafaf8")}>
      <MinimalShapes w={w} h={h} accent={accent} bg="#fafaf8" ink={INK} strong={accent} page={p.page} quiet />
      <Stack wide={wide} flipped={p.template.flipped} gap={34} pad={`${38 + safe}px 44px ${48 + safe}px`} header={
        <div style={row}>
          {tag ? (
            <span style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: FLYER_FONT.sans, fontSize: 15, fontWeight: 600, lineHeight: 1, color: "#454a55", whiteSpace: "nowrap" }}>
              <span style={{ width: 11, height: 11, borderRadius: "50%", background: accent }} />{tag}
            </span>
          ) : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={<FramedPhoto src={imageUrl} accent={accent} style={wide ? undefined : { left: "15%", right: "15%" }} frame={{ borderRadius: 14 }} />}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, textAlign: wide ? "left" : "center" }}>
          {title && <FitText maxH={h * (wide ? 0.44 : 0.23)} max={wide ? 40 : 48} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.sans, fontWeight: 600, lineHeight: 1.12, letterSpacing: "-.045em" }}>{title}</FitText>}
          <Subtext color="#5a5f69" size={17}>{sub}</Subtext>
        </div>
      </Stack>
    </div>
  )
}

// ─── Bento ────────────────────────────────────────────────────────────────────
function Bento(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const gap = 10
  const second = shiftHue(accent, 46)
  const tile: CSSProperties = { position: "relative", overflow: "hidden", borderRadius: 26 }
  const onAccent = readableOn(accent)
  const words = (
    <div style={{ ...tile, flexShrink: 0, background: accent, padding: "28px 28px 26px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 12, ...(wide && { width: "52%" }) }}>
      {title && <FitText maxH={h * (wide ? 0.42 : 0.26)} max={wide ? 42 : 58} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.grotesque, fontWeight: 700, lineHeight: 1.04, letterSpacing: "-.035em" }}>{title}</FitText>}
      <Subtext color={alpha(onAccent, 0.88)} size={18}>{sub}</Subtext>
    </div>
  )
  const pictures = (
    <div style={{ flex: "1 1 0", minHeight: 0, minWidth: 0, display: "flex", gap }}>
      <div style={{ ...tile, flex: "1 1 0", overflow: "visible" }}><FramedPhoto src={imageUrl} accent={accent} frame={{ borderRadius: 26 }} /></div>
      {!wide && (
        <div style={{ width: 112, display: "flex", flexDirection: "column", gap }}>
          <div style={{ ...tile, flex: "1 1 0", background: mix(second, PAPER, 0.55) }}>
            {[0, 1, 2].map((i) => <span key={i} style={{ position: "absolute", left: "50%", bottom: 0, width: 96 - i * 30, height: 76 - i * 21, marginLeft: -(96 - i * 30) / 2, borderRadius: "100px 100px 0 0", background: [mix(second, PAPER, 0.25), second, INK][i] }} />)}
          </div>
          <div style={{ ...tile, flex: "0 0 112px", background: INK, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width={58} height={58} viewBox="0 0 100 100" aria-hidden="true"><path d="M50 4C54 34 66 46 96 50C66 54 54 66 50 96C46 66 34 54 4 50C34 46 46 34 50 4Z" fill={legibleOn(accent, INK, 3)} /></svg>
          </div>
        </div>
      )}
    </div>
  )
  const isFirst = p.template.flipped
  return (
    <div style={{ ...page(w, h, mix(accent, "#eeeef2", 0.88)), padding: `${14 + safe}px 14px`, display: "flex", flexDirection: "column", gap }}>
      <div style={{ ...tile, height: 68, flexShrink: 0, background: PAPER, padding: "0 22px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <span style={{ ...tagText, color: INK }}>{tag}</span>
        <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
      </div>
      <div style={{ flex: "1 1 0", minHeight: 0, display: "flex", flexDirection: wide ? "row" : "column", gap }}>
        {isFirst ? <>{words}{pictures}</> : <>{pictures}{words}</>}
      </div>
    </div>
  )
}

// ─── Dark grid ────────────────────────────────────────────────────────────────
function Grid(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#090a0e", 0.95)
  const strong = legibleOn(accent, bg)
  return (
    <div style={page(w, h, bg)}>
      <GridShapes w={w} h={h} accent={accent} bg={bg} ink={PAPER} strong={strong} page={p.page} quiet />
      <Stack wide={wide} flipped={p.template.flipped} gap={26} pad={`${34 + safe}px 36px ${38 + safe}px`} header={
        <div style={row}>
          <span style={{ fontFamily: FLYER_FONT.mono, fontSize: 15, fontWeight: 600, lineHeight: 1, color: strong, whiteSpace: "nowrap" }}>{tag && `/ ${tag.toLowerCase()}`}</span>
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={PAPER} />
        </div>
      } photo={
        <>
          <FramedPhoto src={imageUrl} accent={accent} style={{ inset: 11 }} frame={{ borderRadius: 4 }} />
          <div style={{ position: "absolute", inset: 0, border: `1.5px solid ${alpha(PAPER, 0.16)}` }}><Corners color={strong} size={22} gap={-2} /></div>
        </>
      }>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.27)} max={wide ? 46 : 62} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.wide, fontWeight: 600, lineHeight: 1.04, letterSpacing: "-.04em" }}>{title}</FitText>}
        <Subtext color="rgba(255,255,255,.8)" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

// ─── Retro ────────────────────────────────────────────────────────────────────
function Retro(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#f8ecd4", 0.93)
  const bands = retroBands(accent)
  const stripes = 56
  return (
    <div style={page(w, h, bg)}>
      <RetroStripes accent={accent} height={stripes + safe} />
      <Stack wide={wide} flipped={p.template.flipped} pad={`${32 + safe}px 36px ${stripes + safe + 24}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, background: bands[0], color: readableOn(bands[0]), borderRadius: 100, padding: "11px 17px" }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={
        // Each band is a frame, so the photo sits inside the rainbow
        bands.reduceRight<ReactNode>((inside, color) => (
          <div style={{ position: "absolute", inset: 0, background: color, borderRadius: "300px 300px 0 0", padding: 11 }}>
            <div style={{ position: "relative", width: "100%", height: "100%" }}>{inside}</div>
          </div>
        ), <FramedPhoto src={imageUrl} accent={accent} frame={{ borderRadius: "300px 300px 0 0" }} />)
      }>
        {title && <FitText maxH={h * (wide ? 0.44 : 0.26)} max={wide ? 48 : 70} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.display, fontWeight: 400, lineHeight: 1, letterSpacing: "-.01em" }}>{title}</FitText>}
        <Subtext color="#4d4336" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

// ─── Neon ─────────────────────────────────────────────────────────────────────
function Neon(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#07060d", 0.95)
  const second = shiftHue(accent, 130)
  return (
    <div style={page(w, h, bg)}>
      <NeonShapes w={w} h={h} accent={accent} bg={bg} ink={PAPER} strong={accent} page={p.page} quiet />
      <Stack wide={wide} flipped={p.template.flipped} gap={30} pad={`${34 + safe}px 40px ${40 + safe}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, color: PAPER, borderRadius: 100, padding: "11px 17px", ...tube(second, 2) }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={PAPER} />
        </div>
      } photo={
        <>
          <div style={{ position: "absolute", inset: "14px -10px -10px 14px", borderRadius: 26, ...tube(second) }} />
          <FramedPhoto src={imageUrl} accent={accent} frame={{ borderRadius: 26, ...tube(accent, 4) }} />
        </>
      }>
        {title && <FitText maxH={h * (wide ? 0.48 : 0.27)} max={wide ? 46 : 62} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.wide, fontWeight: 800, fontStretch: "108%", lineHeight: 1.02, letterSpacing: "-.035em" }}>{title}</FitText>}
        <Subtext color="rgba(255,255,255,.82)" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

// ─── Scrapbook ────────────────────────────────────────────────────────────────
function Scrap(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const bg = mix(accent, "#fbf8f1", 0.95)
  const print: CSSProperties = { position: "absolute", background: PAPER, boxShadow: `0 12px 26px ${alpha(INK, 0.2)}` }
  return (
    <div style={page(w, h, bg)}>
      <ScrapShapes w={w} h={h} accent={accent} bg={bg} ink={INK} strong={accent} page={p.page} quiet />
      <Stack wide={wide} flipped={p.template.flipped} gap={30} pad={`${32 + safe}px 38px ${38 + safe}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, background: accent, color: readableOn(accent), borderRadius: 2, padding: "11px 15px", transform: "rotate(-2deg)" }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={
        <>
          <div style={{ ...print, inset: "4px 7% 6px 9%", background: mix(accent, PAPER, 0.55), transform: "rotate(5deg)" }} />
          <div style={{ ...print, inset: "8px 7% 2px 7%", transform: "rotate(-2.5deg)" }}>
            <FramedPhoto src={imageUrl} accent={accent} style={{ inset: "14px 14px 40px 14px" }} />
            <Tape color={mix(shiftHue(accent, 150), PAPER, 0.2)} style={{ left: "50%", marginLeft: -58, top: -17, transform: "rotate(-3deg)" }} />
          </div>
        </>
      }>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.27)} max={wide ? 52 : 74} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.serif, fontWeight: 400, lineHeight: 1, letterSpacing: "-.02em" }}>{title}</FitText>}
        <Subtext color="#4d4a45" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

// ─── Bauhaus ──────────────────────────────────────────────────────────────────
function Bauhaus(p: LayoutProps) {
  const { w, h, imageUrl } = p
  const { accent, headline, tag, title, sub, wide, safe } = resolve(p)
  const size = wide ? 62 : 90
  const flipped = !!p.template.flipped
  return (
    <div style={page(w, h, mix(accent, "#f6f1e6", 0.94))}>
      <Stack wide={wide} flipped={flipped} gap={24} pad={`${30 + safe}px 36px ${34 + safe}px`} header={
        <div style={row}>
          {tag ? <span style={{ ...tagText, background: INK, color: PAPER, padding: "12px 15px" }}>{tag}</span> : <span />}
          <Brand logoUrl={p.logoUrl} hidden={p.hideLogo} color={INK} />
        </div>
      } photo={
        // Runs off both sides of the page, whatever is above or below it
        <div style={{ position: "absolute", left: wide ? 0 : -36, right: -36, top: 0, bottom: 0, overflow: "hidden" }}>
          <BauhausTiles cols={2} rows={Math.ceil(h / size)} size={size} accent={accent} seed={flipped ? 3 : 1} style={{ left: 0, top: 0 }} />
          <div style={{ position: "absolute", left: size * 2, right: 0, top: 0, bottom: 0, overflow: "hidden" }}><Backdrop src={imageUrl} accent={accent} /></div>
        </div>
      }>
        {title && <FitText maxH={h * (wide ? 0.5 : 0.29)} max={wide ? 50 : 76} style={{ color: headline, fontFamily: p.fontFamily ?? FLYER_FONT.grotesque, fontWeight: 800, lineHeight: 0.98, letterSpacing: "-.04em" }}>{title}</FitText>}
        <Subtext color="#3b3d42" size={18}>{sub}</Subtext>
      </Stack>
    </div>
  )
}

export const LAYOUT_COMPONENTS: Record<FlyerLayout, ComponentType<LayoutProps>> = {
  ...PHOTO_LAYOUTS,
  aura: Aura,
  luxe: Luxe,
  cutout: Cutout,
  swiss: Swiss,
  pop: Pop,
  glass: Glass,
  soft: Soft,
  minimal: Minimal,
  bento: Bento,
  grid: Grid,
  retro: Retro,
  neon: Neon,
  scrap: Scrap,
  bauhaus: Bauhaus,
}
