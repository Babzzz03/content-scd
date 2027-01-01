"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { AlertTriangle, ArrowLeft, History, KeyRound, LayoutDashboard, LogOut, ShieldCheck, Users } from "lucide-react"
import { ServerNotice } from "@/components/layout/server-notice"
import { ThemeToggle } from "@/components/layout/theme-toggle"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarInset,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { useUser } from "@/lib/user-context"

const NAV = [
  { label: "Overview", href: "/admin", icon: LayoutDashboard },
  { label: "Customers", href: "/admin/customers", icon: Users },
  { label: "Zernio keys", href: "/admin/keys", icon: KeyRound },
  { label: "Problems", href: "/admin/problems", icon: AlertTriangle },
  { label: "Activity", href: "/admin/activity", icon: History },
]

function AdminSidebar() {
  const pathname = usePathname()
  const { signOut } = useUser()
  const { setOpenMobile } = useSidebar()

  return (
    <Sidebar>
      <SidebarHeader className="border-b border-sidebar-border px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ShieldCheck className="size-4" />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-sm leading-none font-semibold">PostFlow</span>
            <span className="text-xs text-muted-foreground">Super admin</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map(({ label, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild isActive={pathname === href}>
                    <Link href={href} onClick={() => setOpenMobile(false)}><Icon /><span>{label}</span></Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild><Link href="/dashboard"><ArrowLeft /><span>Back to the app</span></Link></SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={signOut}><LogOut /><span>Sign out</span></SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}

/** The server refuses everybody else anyway. This only keeps them from an empty page. */
export function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading, isAuthenticated, refreshUser } = useUser()

  if (isLoading) {
    return <div className="flex h-svh items-center justify-center"><Spinner /></div>
  }

  if (!user.isSuperAdmin) {
    return (
      <div className="flex h-svh items-center justify-center p-4">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
            <EmptyTitle>{isAuthenticated ? "Only for administrators" : "We could not check who you are"}</EmptyTitle>
            <EmptyDescription>
              {isAuthenticated ? "Your account cannot open this page." : "Sign in, or try again when the server is back."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            {isAuthenticated
              ? <Button asChild><Link href="/dashboard">Go to your dashboard</Link></Button>
              : <><Button asChild><Link href="/login">Sign in</Link></Button><Button variant="outline" onClick={refreshUser}>Try again</Button></>}
          </EmptyContent>
        </Empty>
      </div>
    )
  }

  return (
    <SidebarProvider className="h-svh overflow-hidden">
      <AdminSidebar />
      <SidebarInset className="min-w-0">
        <header className="flex h-12 shrink-0 items-center justify-between border-b px-4">
          <div className="flex items-center gap-2">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 h-4" />
            <span className="text-sm text-muted-foreground">{user.email}</span>
          </div>
          <ThemeToggle />
        </header>
        <ServerNotice />
        <main className="min-h-0 flex-1 overflow-auto">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-6">{children}</div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  )
}
