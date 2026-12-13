import AdminLayout from './AdminLayout.jsx'
import { SALES_NAV } from '@/components/navigation/navigation.js'

/** Sales portal: the staff layout with the salesperson's own navigation. */
export default function SalesLayout() {
  return <AdminLayout nav={SALES_NAV} label="Sales portal" showProfileLink={false} notificationsPath="/sales/notifications" />
}
