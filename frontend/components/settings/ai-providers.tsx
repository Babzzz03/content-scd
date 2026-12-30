import { CheckCircle2, Sparkles } from "lucide-react"

/** The AI runs on PostFlow's own key, so there is nothing for a customer to set up. */
export function AIProviders() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10">
          <Sparkles className="size-4 text-primary" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">AI</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Writes your posts, replies and ideas</p>
        </div>
      </div>
      <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
        <div>
          <p className="text-sm font-medium">Ready to use</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            AI is included in your plan. You do not need a key of your own. Fill in your Brand Voice so it writes like you.
          </p>
        </div>
      </div>
    </div>
  )
}
