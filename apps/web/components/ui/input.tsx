import * as React from "react"
import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-md border bg-card px-3 py-1 text-base disabled:opacity-50 aria-invalid:border-destructive file:bg-secondary file:mr-3 file:rounded file:px-2.5 file:py-1 file:text-sm file:font-medium",
        className
      )}
      {...props}
    />
  )
}

export { Input }
