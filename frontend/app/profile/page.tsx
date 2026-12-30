"use client"

import { useRef, useState } from "react"
import Link from "next/link"
import { Camera, Check, CreditCard, Loader2, LogOut, Save, UserCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { useUser, getInitials, PLAN_LABELS, PLAN_COLORS } from "@/lib/user-context"
import { authApi } from "@/lib/api/auth"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

const PLAN_FEATURES: Record<string, string[]> = {
  free: ["10 posts a month", "1 platform", "20 AI generations a month"],
  starter: ["60 posts a month", "3 platforms", "Scheduling", "Brand Voice"],
  pro: ["Unlimited posts", "5 platforms", "Unlimited AI", "Brand Voice", "Lead finder"],
  agency: ["Everything in Pro", "Team seats", "Priority support", "Custom integrations"],
  enterprise: ["Everything in Pro", "Team seats", "Priority support", "Custom integrations"],
}

const PHOTO_SIZE = 256

const messageOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** A phone photo is several megabytes and is only ever shown as a small circle. */
const toSquarePhoto = async (file: File) => {
  const img = await createImageBitmap(file)
  const side = Math.min(img.width, img.height)
  const canvas = document.createElement("canvas")
  canvas.width = canvas.height = PHOTO_SIZE
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("no canvas")
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, PHOTO_SIZE, PHOTO_SIZE)
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
  return canvas.toDataURL("image/jpeg", 0.88)
}

// ─── Name and photo ───────────────────────────────────────────────────────────

function ProfileForm() {
  const { user, updateUser } = useUser()
  const [name, setName] = useState(user.name)
  const [photo, setPhoto] = useState(user.avatarUrl)
  const [isSaving, setIsSaving] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isDirty = name.trim() !== user.name || photo !== user.avatarUrl

  const handlePhoto = async (file?: File) => {
    if (!file) return
    try {
      setPhoto(await toSquarePhoto(file))
    } catch {
      toast.error("That photo could not be opened", { description: "Try a PNG, JPG or WebP file" })
    }
  }

  const handleSave = async () => {
    if (!name.trim()) { toast.error("Name is required"); return }
    setIsSaving(true)
    try {
      const saved = await updateUser({ name: name.trim(), ...(photo !== user.avatarUrl && { avatarUrl: photo }) })
      setName(saved.name)
      setPhoto(saved.avatarUrl)
      toast.success("Profile saved")
    } catch (err: unknown) {
      toast.error(messageOf(err, "Your profile could not be saved"))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="rounded-xl border bg-card p-5 space-y-5">
      <h2 className="text-sm font-semibold">Profile Information</h2>

      <div className="flex items-center gap-4">
        <Avatar className="size-16">
          {photo && <AvatarImage src={photo} alt={name} />}
          <AvatarFallback className="text-lg font-bold bg-primary text-primary-foreground">
            {getInitials(name || "?")}
          </AvatarFallback>
        </Avatar>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
            <Camera data-icon="inline-start" />
            Change photo
          </Button>
          {photo && <Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(null)}>Remove</Button>}
          <input
            ref={fileInputRef}
            type="file"
            aria-label="Profile photo"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => { handlePhoto(e.target.files?.[0]); e.target.value = "" }}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="profile-name">Display Name</Label>
        <Input id="profile-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="Your name or brand name" />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="profile-email">Email Address</Label>
        <Input id="profile-email" type="email" value={user.email} readOnly className="text-muted-foreground" />
        <p className="text-xs text-muted-foreground">You sign in with this address. It cannot be changed yet.</p>
      </div>

      <Button className="w-full" onClick={handleSave} disabled={!isDirty || isSaving}>
        {isSaving ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Save data-icon="inline-start" />}
        {isSaving ? "Saving..." : "Save Changes"}
      </Button>
    </section>
  )
}

// ─── Password ─────────────────────────────────────────────────────────────────

function PasswordForm() {
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const [isSaving, setIsSaving] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (next.length < 8) { toast.error("New password must be at least 8 characters"); return }
    if (next !== confirm) { toast.error("The new passwords do not match"); return }
    setIsSaving(true)
    try {
      await authApi.changePassword(current, next)
      setCurrent("")
      setNext("")
      setConfirm("")
      toast.success("Password changed", { description: "Other devices have been signed out." })
    } catch (err: unknown) {
      toast.error(messageOf(err, "Your password could not be changed"))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <h2 className="text-sm font-semibold">Change Password</h2>
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="current-password">Current Password</Label>
          <Input id="current-password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="new-password">New Password</Label>
          <Input id="new-password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="Min. 8 characters" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="confirm-password">Confirm New Password</Label>
          <Input id="confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        <Button type="submit" variant="outline" className="w-full" disabled={!current || !next || !confirm || isSaving}>
          {isSaving && <Loader2 className="animate-spin" data-icon="inline-start" />}
          Update Password
        </Button>
      </form>
    </section>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ProfilePage() {
  const { user, isLoading, isAuthenticated, signOut } = useUser()

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="sticky top-0 z-10 bg-background flex items-center gap-3 px-4 py-4 sm:px-6 sm:py-5 border-b">
        <div className="flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <UserCircle className="size-4 sm:size-5 text-primary" />
        </div>
        <div className="min-w-0">
          <h1 className="text-base sm:text-xl font-semibold leading-tight">My Profile</h1>
          <p className="text-xs text-muted-foreground mt-0.5">Manage your account details and plan</p>
        </div>
      </div>

      <div className="p-4 sm:p-6 max-w-5xl">
        {/* The forms start from the saved values, so they wait until those are here */}
        {isLoading ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Skeleton className="h-80 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        ) : !isAuthenticated ? (
          <p className="text-sm text-muted-foreground">Your profile could not be loaded. Please reload the page.</p>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:gap-8 lg:grid-cols-2 lg:gap-6">
            <div className="space-y-6">
              <ProfileForm />
              <PasswordForm />
            </div>

            <div className="space-y-6">
              <section className="rounded-xl border bg-card p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold">Plan & Billing</h2>
                  <Badge className={cn("text-[11px] font-semibold", PLAN_COLORS[user.plan])}>{PLAN_LABELS[user.plan]}</Badge>
                </div>

                <div className="rounded-lg bg-muted/40 border p-4 space-y-2">
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Your plan includes</p>
                  <ul className="space-y-1.5">
                    {PLAN_FEATURES[user.plan].map((f) => (
                      <li key={f} className="flex items-center gap-2 text-sm">
                        <Check className="size-3.5 text-primary shrink-0" />
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>

                {user.joinedAt && (
                  <p className="text-xs text-muted-foreground">
                    Member since{" "}
                    <span className="font-medium text-foreground">
                      {user.joinedAt.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
                    </span>
                  </p>
                )}

                <Separator />

                <Button asChild className="w-full" size="sm" variant={user.plan === "free" ? "default" : "outline"}>
                  <Link href="/subscription">
                    <CreditCard data-icon="inline-start" />
                    {user.plan === "free" ? "See plans" : "Manage plan"}
                  </Link>
                </Button>
              </section>

              <section className="rounded-xl border bg-card p-5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold">Sign out</h2>
                  <p className="text-xs text-muted-foreground">Sign out of PostFlow on this device</p>
                </div>
                <Button variant="outline" size="sm" onClick={signOut}>
                  <LogOut data-icon="inline-start" />
                  Sign Out
                </Button>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
