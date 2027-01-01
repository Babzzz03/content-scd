import type { Metadata } from "next"
import { AdminLayout } from "@/components/admin/admin-layout"

export const metadata: Metadata = { title: "PostFlow admin", robots: { index: false, follow: false } }

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AdminLayout>{children}</AdminLayout>
}
