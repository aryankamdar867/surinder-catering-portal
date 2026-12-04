import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { AdminGuestOnly, GuestOnly, RequireAdmin, RequireAuth } from '@/auth/guards.jsx'
import PageLoader from '@/components/feedback/PageLoader.jsx'
import AuthLayout from '@/layouts/AuthLayout.jsx'
import PublicLayout from '@/layouts/PublicLayout.jsx'
import ForgotPasswordPage from '@/pages/auth/ForgotPasswordPage.jsx'
import LoginPage from '@/pages/auth/LoginPage.jsx'
import RegisterPage from '@/pages/auth/RegisterPage.jsx'
import ResetPasswordPage from '@/pages/auth/ResetPasswordPage.jsx'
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

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<AuthLayout />}>
          <Route element={<GuestOnly />}>
            <Route path="login" element={<LoginPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
          </Route>
          {/* Owner sign-in: same LoginPage and Supabase auth, owner wording. */}
          <Route element={<AdminGuestOnly />}>
            <Route path="admin/login" element={<LoginPage variant="admin" />} />
          </Route>
          {/* Not guest-only: the reset link signs the user in with a recovery session. */}
          <Route path="reset-password" element={<ResetPasswordPage />} />
        </Route>

        <Route element={<RequireAuth />}>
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

          <Route path="admin" element={<RequireAdmin />}>
            <Route element={<AdminLayout />}>
              <Route index element={<AdminDashboardPage />} />
              <Route path="enquiries" element={<AdminEnquiriesPage />} />
              <Route path="enquiries/:id" element={<AdminEnquiryDetailPage />} />
              <Route path="quotations/:id" element={<QuotationPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="dishes" element={<DishesPage />} />
              <Route path="dishes/new" element={<DishFormPage />} />
              <Route path="dishes/:id" element={<DishFormPage />} />
              <Route path="catalogue" element={<CatalogueGroupsPage />} />
              <Route path="master" element={<CustomerEventMasterPage />} />
              <Route path="master/:customerId" element={<CustomerRecordPage />} />
              <Route path="export" element={<DataExportPage />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </Suspense>
  )
}
