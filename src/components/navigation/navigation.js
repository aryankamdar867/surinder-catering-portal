import { Bell, CalendarDays, CalendarRange, ClipboardCheck, ClipboardList, FileSpreadsheet, IndianRupee, LayoutDashboard, PackagePlus, Plus, Sparkles, Table2, Tags, UserRound, UsersRound, UtensilsCrossed } from 'lucide-react'

// Navigation grows as each phase adds pages (enquiries, quotations, …).

export const CUSTOMER_NAV = [
  { to: '/account', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/account/enquiries', label: 'Enquiries', icon: ClipboardList },
  { to: '/account/menu', label: 'Menu', icon: UtensilsCrossed },
  { to: '/account/profile', label: 'Profile', icon: UserRound },
]

export const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/enquiries', label: 'Enquiries', icon: ClipboardList },
  { to: '/admin/approvals', label: 'Approvals & pipeline', icon: ClipboardCheck },
  { to: '/admin/events', label: 'All events & reports', icon: CalendarRange },
  { to: '/admin/master', label: 'Customer & Event Master', icon: Table2 },
  { to: '/admin/notifications', label: 'Notifications', icon: Bell },
  { to: '/admin/dishes', label: 'Dishes', icon: UtensilsCrossed },
  { to: '/admin/catalogue', label: 'Categories & cuisines', icon: Tags },
  { to: '/admin/packages', label: 'Packages & prices', icon: IndianRupee },
  { to: '/admin/addons', label: 'Add-ons', icon: PackagePlus },
  { to: '/admin/ai-priority', label: 'AI priority dishes', icon: Sparkles },
  { to: '/admin/export', label: 'Data export', icon: FileSpreadsheet },
  { to: '/admin/staff', label: 'Team', icon: UsersRound },
  { to: '/admin/calendar', label: 'Calendar', icon: CalendarDays },
]

export const SALES_NAV = [
  { to: '/sales', label: 'My events', icon: ClipboardList, end: true },
  { to: '/sales/events/new', label: 'New event', icon: Plus },
  { to: '/sales/notifications', label: 'Notifications', icon: Bell },
]
