import Image from 'next/image'

export function YamchaLogo({ className }: { className?: string }) {
  return (
    <Image
      src="/logo.jpg"
      alt="Yamcha Corner logo"
      width={96}
      height={96}
      priority
      className={`rounded-full object-cover ring-2 ring-border ${className ?? ''}`}
    />
  )
}
