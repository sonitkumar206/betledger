// Date picker calendar, styled for the app (react-day-picker 10).
import * as React from "react"
import { ChevronLeft, ChevronRight } from "lucide-react" // month arrows
import { DayPicker } from "react-day-picker"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"

export type CalendarProps = React.ComponentProps<typeof DayPicker>

function Calendar({ className, classNames, showOutsideDays = true, ...props }: CalendarProps) {
  // Shared look for the previous/next month buttons.
  const navButton = cn(buttonVariants({ variant: "outline" }), "h-7 w-7 min-h-7 bg-transparent p-0 opacity-60 hover:opacity-100")
  return (
    <DayPicker
      showOutsideDays={showOutsideDays} // show greyed days from neighbouring months
      className={cn("p-3", className)}
      classNames={{
        months: "relative flex flex-col gap-4", // anchor for the arrows
        month: "space-y-4",
        month_caption: "flex h-7 items-center justify-center",
        caption_label: "text-sm font-medium",
        nav: "absolute inset-x-0 top-0 z-10 flex h-7 items-center justify-between pointer-events-none", // arrows sit either side of the month name
        button_previous: cn(navButton, "pointer-events-auto"),
        button_next: cn(navButton, "pointer-events-auto"),
        month_grid: "border-collapse",
        weekdays: "flex",
        weekday: "w-9 text-[0.8rem] font-normal text-muted-foreground",
        week: "mt-2 flex w-full",
        day: "h-9 w-9 p-0 text-center text-sm", // table cell
        day_button: cn(buttonVariants({ variant: "ghost" }), "h-9 w-9 p-0 font-normal text-inherit"), // the tappable day
        today: "rounded-md bg-accent text-accent-foreground",
        selected: "rounded-md bg-primary! text-primary-foreground!", // wins over "today"
        outside: "text-muted-foreground opacity-60",
        disabled: "text-muted-foreground opacity-50",
        hidden: "invisible",
        ...classNames, // caller overrides
      }}
      components={{
        // One arrow component handles both directions.
        Chevron: ({ orientation }) =>
          orientation === "left" ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />,
      }}
      {...props}
    />
  )
}

export { Calendar }
