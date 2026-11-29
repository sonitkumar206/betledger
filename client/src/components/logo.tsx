export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-label="Bet Ledger logo"
      data-testid="img-logo"
    >
      {/* Four bars of differing height representing four bookmakers consolidated into one ledger */}
      <rect x="3" y="14" width="5" height="15" rx="1" fill="currentColor" opacity="0.55" />
      <rect x="10" y="9" width="5" height="20" rx="1" fill="currentColor" opacity="0.75" />
      <rect x="17" y="3" width="5" height="26" rx="1" fill="currentColor" />
      <rect x="24" y="11" width="5" height="18" rx="1" fill="currentColor" opacity="0.65" />
    </svg>
  );
}
