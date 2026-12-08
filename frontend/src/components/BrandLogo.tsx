export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      {/* Custom geometric SVG mark: precision 9:16 crop-cut frame */}
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill="#141413" />
        {/* Precision vertical frame & diagonal splice cut */}
        <path
          d="M11 8.5H19.5C20.6046 8.5 21.5 9.39543 21.5 10.5V15.2L17.5 19.2V11.5H13.5V20.5H16.2L13.2 23.5H11C9.89543 23.5 9 22.6046 9 21.5V10.5C9 9.39543 9.89543 8.5 11 8.5Z"
          fill="#FFFFFF"
        />
        {/* Studio forest accent cut-corner */}
        <path
          d="M21.5 18.2L16.2 23.5H19.5C20.6046 23.5 21.5 22.6046 21.5 21.5V18.2Z"
          fill="#10B981"
        />
      </svg>

      {!compact && (
        <div className="flex flex-col leading-none">
          <div className="flex items-baseline gap-1">
            <span className="font-display font-extrabold text-[16px] tracking-[-0.03em] text-[#141413]">
              ClipForge
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#0D7A5F] inline-block" />
          </div>
          <span className="font-mono text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#8C8980] mt-1">
            Studio
          </span>
        </div>
      )}
    </div>
  );
}
