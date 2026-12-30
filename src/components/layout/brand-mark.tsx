"use client";

import { MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { useBrand } from "@/hooks/use-brand";

/** Logo square: the client's logo when configured, else the default icon. */
export function BrandLogo({
  className,
  iconClassName,
  fallbackClassName,
}: {
  className?: string;
  iconClassName?: string;
  fallbackClassName?: string;
}) {
  const brand = useBrand();
  if (brand?.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={brand.logoUrl}
        alt={brand.name ?? "Logo"}
        className={cn("object-contain", className)}
      />
    );
  }
  return (
    <div className={cn("flex items-center justify-center", className, fallbackClassName)}>
      <MessageSquare className={iconClassName} />
    </div>
  );
}

/** Brand name when configured, else the given default text. */
export function BrandName({ fallback }: { fallback: string }) {
  const brand = useBrand();
  return <>{brand?.name || fallback}</>;
}
