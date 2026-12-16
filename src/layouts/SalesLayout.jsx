import AdminLayout from './AdminLayout.jsx'
import { SALES_NAV } from '@/components/navigation/navigation.js'

/** Sales: the team layout with the salesperson's own navigation. */
export default function SalesLayout() {
  return <AdminLayout nav={SALES_NAV} label="Sales" showProfileLink={false} notificationsPath="/sales/notifications" />
}
