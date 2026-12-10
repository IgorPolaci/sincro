import Image from "next/image";
import { cn } from "@/lib/utils";
import type { BrandIdentity } from "@/lib/brand";

export function BrandLogo({
  brand,
  size = 36,
  className,
}: {
  brand: BrandIdentity;
  size?: number;
  className?: string;
}) {
  if (brand.mark) {
    return (
      <Image
        src={brand.mark}
        alt={brand.name}
        width={size}
        height={size}
        unoptimized
        className={cn("shrink-0 object-contain select-none", className)}
      />
    );
  }
  return (
    <span
      aria-label={brand.name}
      className={cn(
        "grid shrink-0 place-items-center rounded-full border-2 border-sky-400/80 bg-sky-500/10 font-black tracking-tight text-sky-300",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.32)) }}
    >
      {brand.fallback}
    </span>
  );
}
