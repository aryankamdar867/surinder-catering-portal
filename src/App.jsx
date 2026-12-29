import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AdminGuestOnly, CustomerArea, GuestOnly, RequireAdmin, RequireAuth, RequireSalesperson, SalesGuestOnly } from '@/auth/guards.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import AuthLayout from '@/layouts/AuthLayout.jsx'
import PublicLayout from '@/layouts/PublicLayout.jsx'
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage.jsx'
import LoginPage from '@/pages/auth/LoginPage.jsx'
import RegisterPage from '@/pages/auth/RegisterPage.jsx'
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage.jsx'
import TeamLoginPage from '@/pages/auth/TeamLoginPage.jsx'
import NotFoundPage from '@/pages/NotFoundPage.jsx'
import HomePage from '@/pages/public/HomePage.jsx'

// Portal areas are loaded on demand so public visitors download less.
const CustomerLayout = lazy(() => import('@/layouts/CustomerLayout.jsx'))
const CustomerDashboardPage = lazy(() => import('@/pages/customer/CustomerDashboardPage.jsx'))
const ProfilePage = lazy(() => import('@/pages/customer/ProfilePage.jsx'))
const MenuPage = lazy(() => import('@/pages/customer/MenuPage.jsx'))
const EnquiriesPage = lazy(() => import('@/pages/customer/enquiry/EnquiriesPage.jsx'))
const NewEnquiryPage = lazy(() => import('@/pages/customer/enquiry/NewEnquiryPage.jsx'))
const EnquiryDetailPage = lazy(() => import('@/pages/customer/enquiry/EnquiryDetailPage.jsx'))
const NotificationsPage = lazy(() => import('@/pages/shared/NotificationsPage.jsx'))
const CustomerQuotationPage = lazy(() => import('@/pages/customer/quotation/CustomerQuotationPage.jsx'))
const AdminLayout = lazy(() => import('@/layouts/AdminLayout.jsx'))
const AdminDashboardPage = lazy(() => import('@/pages/admin/AdminDashboardPage.jsx'))
const DishesPage = lazy(() => import('@/pages/admin/DishesPage.jsx'))
const DishFormPage = lazy(() => import('@/pages/admin/DishFormPage.jsx'))
const CatalogueGroupsPage = lazy(() => import('@/pages/admin/CatalogueGroupsPage.jsx'))
const AdminEnquiriesPage = lazy(() => import('@/pages/admin/enquiries/AdminEnquiriesPage.jsx'))
const AdminEnquiryDetailPage = lazy(() => import('@/pages/admin/enquiries/AdminEnquiryDetailPage.jsx'))
const QuotationPage = lazy(() => import('@/pages/admin/quotations/QuotationPage.jsx'))
const CustomerEventMasterPage = lazy(() => import('@/pages/admin/master/CustomerEventMasterPage.jsx'))
const CustomerRecordPage = lazy(() => import('@/pages/admin/master/CustomerRecordPage.jsx'))
const DataExportPage = lazy(() => import('@/pages/admin/DataExportPage.jsx'))
const StaffPage = lazy(() => import('@/pages/admin/StaffPage.jsx'))
const AdminCalendarPage = lazy(() => import('@/pages/admin/AdminCalendarPage.jsx'))
const SalesLayout = lazy(() => import('@/layouts/SalesLayout.jsx'))
const SalesDashboardPage = lazy(() => import('@/pages/sales/SalesDashboardPage.jsx'))
const SalesEnquiryPage = lazy(() => import('@/pages/sales/SalesEnquiryPage.jsx'))
const EventFormPage = lazy(() => import('@/pages/staff/EventFormPage.jsx'))
const ApprovalsPage = lazy(() => import('@/pages/admin/ApprovalsPage.jsx'))
const PackagesAdminPage = lazy(() => import('@/pages/admin/PackagesAdminPage.jsx'))
const AddonsAdminPage = lazy(() => import('@/pages/admin/AddonsAdminPage.jsx'))
const AiPriorityPage = lazy(() => import('@/pages/admin/AiPriorityPage.jsx'))
const EventsReportPage = lazy(() => import('@/pages/admin/EventsReportPage.jsx'))
const EnquirePage = lazy(() => import('@/pages/public/EnquirePage.jsx'))
const PackagesPage = lazy(() => import('@/pages/public/PackagesPage.jsx'))
const PublicMenuPage = lazy(() => import('@/pages/public/PublicMenuPage.jsx'))

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="enquire" element={<EnquirePage />} />
          <Route path="packages" element={<PackagesPage />} />
          <Route path="menu" element={<PublicMenuPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route element={<GuestOnly />}>
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
          </Route>
          {/* Admin sign-in: same LoginPage and Supabase auth, Admin wording. */}
          <Route element={<AdminGuestOnly />}>
            <Route path="admin/login" element={<LoginPage variant="admin" />} />
          </Route>
          {/* Salesperson sign-in: same LoginPage and Supabase auth, sales wording. */}
          <Route element={<SalesGuestOnly />}>
            <Route path="sales/login" element={<LoginPage variant="sales" />} />
          </Route>
          {/* Footer "Team login": a choice between the Sales and Admin sign-in pages. */}
          <Route path="team-login" element={<TeamLoginPage />} />
          {/* Not guest-only: the reset link signs the user in with a recovery session. */}
          <Route path="reset-password" element={<ResetPasswordPage />} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route element={<CustomerArea />}>
            <Route path="account" element={<CustomerLayout />}>
              <Route index element={<CustomerDashboardPage />} />
              <Route path="menu" element={<MenuPage />} />
              <Route path="enquiries" element={<EnquiriesPage />} />
              <Route path="enquiries/new" element={<NewEnquiryPage />} />
              <Route path="enquiries/:id" element={<EnquiryDetailPage />} />
              <Route path="quotations/:id" element={<CustomerQuotationPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="profile" element={<ProfilePage />} />
            </Route>
          </Route>

          <Route path="sales" element={<RequireSalesperson />}>
            <Route element={<SalesLayout />}>
              <Route index element={<SalesDashboardPage />} />
              <Route path="enquiries/:id" element={<SalesEnquiryPage />} />
              <Route path="enquiries/:id/edit" element={<EventFormPage portal="sales" />} />
              <Route path="events/new" element={<EventFormPage portal="sales" />} />
              <Route path="notifications" element={<NotificationsPage />} />
            </Route>
          </Route>

          <Route path="admin" element={<RequireAdmin />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="enquiries" element={<AdminEnquiriesPage />} />
              <Route path="enquiries/:id" element={<AdminEnquiryDetailPage />} />
              <Route path="enquiries/:id/edit" element={<EventFormPage portal="admin" />} />
              <Route path="events/new" element={<EventFormPage portal="admin" />} />
              <Route path="events" element={<EventsReportPage />} />
              <Route path="approvals" element={<ApprovalsPage />} />
              <Route path="packages" element={<PackagesAdminPage />} />
              <Route path="addons" element={<AddonsAdminPage />} />
              <Route path="ai-priority" element={<AiPriorityPage />} />
              <Route path="quotations/:id" element={<QuotationPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="dishes" element={<DishesPage />} />
              <Route path="dishes/new" element={<DishFormPage />} />
              <Route path="dishes/:id" element={<DishFormPage />} />
              <Route path="catalogue" element={<CatalogueGroupsPage />} />
              <Route path="master" element={<CustomerEventMasterPage />} />
              <Route path="master/:customerId" element={<CustomerRecordPage />} />
              <Route path="export" element={<DataExportPage />} />
              <Route path="staff" element={<StaffPage />} />
              <Route path="calendar" element={<AdminCalendarPage />} />
              {/* The audit log page was replaced by the calendar; old bookmarks land there. The
                  audit_log table, its triggers and policies are unchanged. */}
              <Route path="audit" element={<Navigate to="/admin/calendar" replace />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </Suspense>
  )
}
