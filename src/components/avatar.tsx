import { EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

interface PersonAvatarProps {
  name: string;
  color?: string;
  size?: "sm" | "md" | "lg";
  anonymous?: boolean;
  className?: string;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PersonAvatar({
  name,
  color = "#224038",
  size = "md",
  anonymous = false,
  className,
}: PersonAvatarProps) {
  const sizes = {
    sm: "h-9 w-9 text-xs",
    md: "h-11 w-11 text-sm",
    lg: "h-16 w-16 text-lg",
  };
  const iconSizes = {
    sm: "h-4 w-4",
    md: "h-5 w-5",
    lg: "h-6 w-6",
  };

  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-display font-semibold shadow-xs ring-2 ring-secondary select-none",
        anonymous ? "bg-muted text-muted-foreground" : "text-primary-foreground",
        sizes[size],
        className,
      )}
      style={anonymous ? undefined : { backgroundColor: color }}
      aria-hidden="true"
    >
      {anonymous ? <EyeOff className={iconSizes[size]} /> : getInitials(name)}
    </div>
  );
}
