import { Briefcase, CalendarRange, Ellipsis, LayoutDashboard, Target, Wallet, Zap, type LucideIcon } from "lucide-react";

/** `mobile`: also shown in the phone bottom bar (five fit comfortably). */
export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { href: "/home", label: "Home", icon: LayoutDashboard, mobile: true },
  { href: "/today", label: "Today", icon: Zap, mobile: true },
  { href: "/week", label: "Week", icon: CalendarRange },
  { href: "/portfolio", label: "Portfolio", icon: Briefcase },
  { href: "/goals", label: "Goals", icon: Target, mobile: true },
  { href: "/money", label: "Money", icon: Wallet, mobile: true },
  { href: "/more", label: "More", icon: Ellipsis, mobile: true },
];

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
