import { cn } from 'cn'

export function YamchaLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn('text-primary', className)}
    >
      <circle cx="16" cy="16" r="14" stroke="currentColor" strokeWidth="2" />
      {/* Steamed bun silhouette with a pleat line */}
      <path
        d="M8 19c0-5 3.6-9 8-9s8 4 8 9c0 3.3-3.6 5-8 5s-8-1.7-8-5z"
        fill="currentColor"
        fillOpacity="0.2"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M12 10.5c1-1.5 2.5-2.5 4-2.5s3 1 4 2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}
