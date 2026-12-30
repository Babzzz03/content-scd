"use client"

import { useSyncExternalStore } from "react"
import { CloudOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { serverStatus } from "@/lib/api/client"

/**
 * Pages fall back to zeros and empty lists when their data cannot be loaded,
 * which looks exactly like an account that has been wiped. This says otherwise.
 */
export function ServerNotice() {
  const isDown = useSyncExternalStore(serverStatus.subscribe, serverStatus.isDown, () => false)
  if (!isDown) return null
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted px-4 py-2 text-sm">
      <CloudOff className="size-4 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1">
        We could not reach the server, so some of this page is missing. Your saved work is safe.
      </p>
      <Button size="sm" variant="outline" onClick={() => window.location.reload()}>Reload</Button>
    </div>
  )
}
