// Days come as "2027-01-04". Read at midnight here, so they never slip to the day before

export const toDate = (day: string, time = "00:00") => new Date(`${day}T${time}:00`)

export const toDay = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`

export const addDays = (day: string, count: number) => {
  const date = toDate(day)
  date.setDate(date.getDate() + count)
  return toDay(date)
}

export const sayDay = (day: string) =>
  toDate(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })

export const sayRange = (from: string, to: string) => {
  const end = toDate(to).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
  const isSameMonth = from.slice(0, 7) === to.slice(0, 7)
  const start = toDate(from).toLocaleDateString("en-GB", isSameMonth ? { day: "numeric" } : { day: "numeric", month: "short" })
  return `${start} to ${end}`
}

/** The day after the next Sunday. Today when today is a Monday. */
export const nextMonday = () => {
  const today = toDay(new Date())
  return addDays(today, (8 - toDate(today).getDay()) % 7)
}

export const sayMinutes = (minutes: number) => {
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours && `${hours} h`, rest && `${rest} min`].filter(Boolean).join(" ")
}
