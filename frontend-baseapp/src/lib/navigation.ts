import { BookOpen, LayoutGrid, MessageCircle, Settings, ShieldCheck, ShoppingBag, TrendingUp, Utensils, CalendarDays, type LucideIcon } from "lucide-react";

/**
 * Replate 2.0 pauses receipt verification. Its pages, APIs and onchain contract stay in place and come back
 * with NEXT_PUBLIC_ENABLE_LEGACY_FEATURES=true.
 */
export const LEGACY_FEATURES = process.env.NEXT_PUBLIC_ENABLE_LEGACY_FEATURES === "true";

export interface NavItem { href: string; label: string; icon: LucideIcon; desc?: string }

const CORE: NavItem[] = [
    { href: "/", label: "Home", icon: LayoutGrid, desc: "Overview & start" },
    { href: "/meal", label: "Analyze Meal", icon: Utensils, desc: "Photo insight" },
    { href: "/coach", label: "AI Coach", icon: MessageCircle, desc: "Ask about your meals" },
    { href: "/meal-plan", label: "Meal Plan", icon: CalendarDays, desc: "Your next 7 days" },
    { href: "/progress", label: "Progress", icon: TrendingUp, desc: "Weekly review & journey" },
];

const LEGACY: NavItem[] = [
    { href: "/verify-receipt", label: "Verify Receipt", icon: ShoppingBag, desc: "Scan or upload" },
];

/** Bottom bar on mobile: five slots. */
export const PRIMARY_NAV: NavItem[] = CORE;
/** Header (desktop) and side menu. */
export const MAIN_NAV: NavItem[] = [...CORE, ...(LEGACY_FEATURES ? LEGACY : [])];
export const MENU_EXTRA: NavItem[] = [
    { href: "/settings", label: "Settings & Privacy", icon: Settings },
    { href: "/privacy", label: "Privacy Policy", icon: ShieldCheck },
    { href: "/whitepaper", label: "Whitepaper", icon: BookOpen },
];
