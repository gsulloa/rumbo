import { Luggage, Map as MapIcon, MapPin, Route, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const NAV_ITEMS: NavItem[] = [
  { href: "/mapa", label: "Mapa", icon: MapIcon },
  { href: "/lugares", label: "Lugares", icon: MapPin },
  { href: "/rutas", label: "Rutas", icon: Route },
  { href: "/viajes", label: "Viajes", icon: Luggage },
];
