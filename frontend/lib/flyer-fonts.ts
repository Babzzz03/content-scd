import {
  Anton,
  Archivo,
  Bricolage_Grotesque,
  DM_Serif_Display,
  Instrument_Serif,
  JetBrains_Mono,
  Plus_Jakarta_Sans,
} from "next/font/google"

// Flyers are exported as PNGs, so they cannot rely on whatever the device calls
// "system-ui". These ship with the app and look identical everywhere.
// preload is off because most pages never render a flyer.
const anton = Anton({ weight: "400", display: "swap", preload: false })
const archivo = Archivo({ axes: ["wdth"], display: "swap", preload: false })
const bricolage = Bricolage_Grotesque({ display: "swap", preload: false })
const dmSerif = DM_Serif_Display({ weight: "400", display: "swap", preload: false })
const instrumentSerif = Instrument_Serif({ weight: "400", display: "swap", preload: false })
const jetbrains = JetBrains_Mono({ display: "swap", preload: false })
const jakarta = Plus_Jakarta_Sans({ display: "swap", preload: false })

// Plain family names, not CSS variables: html-to-image matches fonts by name
// when embedding them, and cannot resolve var() in an inline style.
export const FLYER_FONT = {
  condensed: anton.style.fontFamily,
  wide: archivo.style.fontFamily,
  grotesque: bricolage.style.fontFamily,
  display: dmSerif.style.fontFamily,
  serif: instrumentSerif.style.fontFamily,
  sans: jakarta.style.fontFamily,
  mono: jetbrains.style.fontFamily,
} as const

// "default" keeps the font each template was designed around.
export const FLYER_FONTS = [
  { id: "default",   name: "Template",  css: FLYER_FONT.sans },
  { id: "condensed", name: "Anton",     css: FLYER_FONT.condensed },
  { id: "wide",      name: "Archivo",   css: FLYER_FONT.wide },
  { id: "grotesque", name: "Bricolage", css: FLYER_FONT.grotesque },
  { id: "display",   name: "DM Serif",  css: FLYER_FONT.display },
  { id: "serif",     name: "Instrument", css: FLYER_FONT.serif },
  { id: "sans",      name: "Jakarta",   css: FLYER_FONT.sans },
  { id: "mono",      name: "JetBrains", css: FLYER_FONT.mono },
] as const
