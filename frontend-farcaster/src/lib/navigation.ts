import { BookOpen, CalendarDays, LayoutGrid, MessageCircle, Settings, ShieldCheck, TrendingUp, Utensils, type LucideIcon } from "lucide-react";

/**
 * Replate 2.0 is meal-focused. The receipt pages (shop, verify-receipt) are paused, not deleted:
 * they render again with NEXT_PUBLIC_ENABLE_LEGACY_FEATURES=true.
 */
export const LEGACY_FEATURES = process.env.NEXT_PUBLIC_ENABLE_LEGACY_FEATURES === "true";

export interface NavItem { href: string; label: string; icon: LucideIcon; desc?: string }

/** Bottom bar: five slots. */
export const PRIMARY_NAV: NavItem[] = [
    { href: "/", label: "Home", icon: LayoutGrid, desc: "Overview & start" },
    { href: "/meal", label: "Analyze Meal", icon: Utensils, desc: "Photo insight" },
    { href: "/coach", label: "AI Coach", icon: MessageCircle, desc: "Ask about your meals" },
    { href: "/meal-plan", label: "Meal Plan", icon: CalendarDays, desc: "Your next 7 days" },
    { href: "/progress", label: "Progress", icon: TrendingUp, desc: "Weekly review & journey" },
];

/** Extra side menu links. */
export const MENU_EXTRA: NavItem[] = [
    { href: "/settings", label: "Settings & Privacy", icon: Settings },
    { href: "/privacy", label: "Privacy Policy", icon: ShieldCheck },
    { href: "/whitepaper", label: "Whitepaper", icon: BookOpen },
];
