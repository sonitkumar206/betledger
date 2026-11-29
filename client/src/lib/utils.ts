// Tiny className helper used by every UI component.
import { clsx } from 'clsx'; // builds a class list from mixed args (strings, arrays, conditionals)
import type { ClassValue } from 'clsx'; // type for those args
import { twMerge } from "tailwind-merge" // resolves conflicting Tailwind classes (last one wins)

// Merges conditional class names, letting later Tailwind utilities override
// earlier ones — the standard shadcn/ui `cn()` helper.
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
