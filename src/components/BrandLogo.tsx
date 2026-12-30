interface BrandLogoProps {
  iconOnly?: boolean;
  size?: number;
  className?: string;
}

/**
 * Reusable minimalist geometric SkillCheck brand mark.
 * Hexagonal cryptographic shield (#F5F5F5) with a precision checkmark
 * and verification vertex node (#C6FF4D).
 */
export function BrandLogo({
  iconOnly = false,
  size = 28,
  className = '',
}: BrandLogoProps) {
  return (
    <span
      className={`inline-flex items-center gap-2.5 shrink-0 select-none ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role={iconOnly ? 'img' : undefined}
        aria-label={iconOnly ? 'SkillCheck' : undefined}
        aria-hidden={iconOnly ? undefined : true}
        className="shrink-0 block"
      >
        {/* Subtle dark surface backing for sharp contrast on layered glass */}
        <path
          d="M14 3.5L23.1 8.75V19.25L14 24.5L4.9 19.25V8.75L14 3.5Z"
          fill="#111318"
          stroke="#F5F5F5"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        {/* Precision checkmark representing verified proof-of-work */}
        <path
          d="M9.4 14.3L12.6 17.5L18.8 11.1"
          stroke="#C6FF4D"
          strokeWidth="2.15"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Cryptographic attestation vertex node */}
        <circle cx="14" cy="3.5" r="1.75" fill="#C6FF4D" />
      </svg>

      {!iconOnly && (
        <span className="font-sans text-[15px] font-bold tracking-[-0.03em] leading-none text-[#F5F5F5] whitespace-nowrap">
          SkillCheck
        </span>
      )}
    </span>
  );
}
