import Image from "next/image";
import { MH_BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export type MhLogoVariant = "full" | "mark" | "mono" | "monogram";

const VARIANT_SRC: Record<MhLogoVariant, string> = {
  full: MH_BRAND.logo,
  mark: MH_BRAND.mark,
  mono: MH_BRAND.mono,
  monogram: MH_BRAND.monogram,
};

function getDimensions(variant: MhLogoVariant, size: number) {
  if (variant === "monogram") {
    return { width: Math.round(size * 2.2), height: size };
  }
  if (variant === "full" || variant === "mono") {
    return { width: Math.round(size * 0.8), height: size };
  }
  return { width: size, height: size };
}

export function MhLogo({
  variant = "mark",
  size = 40,
  className,
  priority = false,
}: {
  variant?: MhLogoVariant;
  size?: number;
  className?: string;
  priority?: boolean;
}) {
  const resolvedVariant: MhLogoVariant =
    (variant === "full" || variant === "mark") && size < 28 ? "monogram" : variant;
  const { width, height } = getDimensions(resolvedVariant, size);

  return (
    <Image
      src={VARIANT_SRC[resolvedVariant]}
      alt={MH_BRAND.name}
      width={width}
      height={height}
      priority={priority}
      unoptimized
      className={cn("shrink-0 object-contain select-none", className)}
    />
  );
}
