import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { NotificationProvider } from './context/NotificationContext';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AppLayout } from './components/AppLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PageLoader } from './components/QueryLoader';
import { LoginPage } from './pages/Login';

const WebsiteRequests = lazy(() => import('./pages/WebsiteRequests').then(m => ({ default: m.WebsiteRequests })));
const DailyOverview  = lazy(() => import('./pages/DailyOverview').then(m => ({ default: m.DailyOverview })));
const Dashboard      = lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
const Reservations   = lazy(() => import('./pages/Reservations').then(m => ({ default: m.Reservations })));
const NewReservation = lazy(() => import('./pages/NewReservation').then(m => ({ default: m.NewReservation })));
const Guests         = lazy(() => import('./pages/Guests').then(m => ({ default: m.Guests })));
const GuestProfile    = lazy(() => import('./pages/GuestProfile').then(m => ({ default: m.GuestProfile })));
const Rooms          = lazy(() => import('./pages/Rooms').then(m => ({ default: m.Rooms })));
const RoomTypes       = lazy(() => import('./pages/RoomTypes').then(m => ({ default: m.RoomTypes })));
const RoomDetail      = lazy(() => import('./pages/RoomDetail').then(m => ({ default: m.RoomDetail })));
const BookingDetail   = lazy(() => import('./pages/BookingDetail').then(m => ({ default: m.BookingDetail })));
const Staff          = lazy(() => import('./pages/Staff').then(m => ({ default: m.Staff })));
const NewStaff       = lazy(() => import('./pages/NewStaff').then(m => ({ default: m.NewStaff })));
const StaffDetail    = lazy(() => import('./pages/StaffDetail').then(m => ({ default: m.StaffDetail })));
const Account        = lazy(() => import('./pages/Account').then(m => ({ default: m.Account })));
const Invoices        = lazy(() => import('./pages/Invoices').then(m => ({ default: m.Invoices })));
const Payments        = lazy(() => import('./pages/Payments').then(m => ({ default: m.Payments })));
const InvoiceView     = lazy(() => import('./pages/InvoiceView').then(m => ({ default: m.InvoiceView })));
const InvoiceDocument = lazy(() => import('./pages/InvoiceDocument').then(m => ({ default: m.InvoiceDocument })));
const Settings        = lazy(() => import('./pages/Settings').then(m => ({ default: m.Settings })));
const Expenses         = lazy(() => import('./pages/Expenses').then(m => ({ default: m.Expenses })));
const Inventory        = lazy(() => import('./pages/Inventory').then(m => ({ default: m.Inventory })));
const InventoryCount   = lazy(() => import('./pages/InventoryCount').then(m => ({ default: m.InventoryCount })));
const Treasury          = lazy(() => import('./pages/Treasury').then(m => ({ default: m.Treasury })));
const CashClosings      = lazy(() => import('./pages/CashClosings').then(m => ({ default: m.CashClosings })));
const CashClosing       = lazy(() => import('./pages/CashClosing').then(m => ({ default: m.CashClosing })));
const Reports            = lazy(() => import('./pages/Reports').then(m => ({ default: m.Reports })));
const KpiLayout            = lazy(() => import('./pages/KpiLayout').then(m => ({ default: m.KpiLayout })));
const KpiOccupancy         = lazy(() => import('./pages/KpiOccupancy').then(m => ({ default: m.KpiOccupancy })));
const KpiBilling           = lazy(() => import('./pages/KpiBilling').then(m => ({ default: m.KpiBilling })));
const KpiProfitability     = lazy(() => import('./pages/KpiProfitability').then(m => ({ default: m.KpiProfitability })));
const AuditLog            = lazy(() => import('./pages/AuditLog').then(m => ({ default: m.AuditLog })));
const Permissions          = lazy(() => import('./pages/Permissions').then(m => ({ default: m.Permissions })));
const Accounts              = lazy(() => import('./pages/Accounts').then(m => ({ default: m.Accounts })));
const TreasuryAccess        = lazy(() => import('./pages/TreasuryAccess').then(m => ({ default: m.TreasuryAccess })));
const Tasks                 = lazy(() => import('./pages/Tasks').then(m => ({ default: m.Tasks })));
const TaskDetail            = lazy(() => import('./pages/TaskDetail').then(m => ({ default: m.TaskDetail })));
const NewTask               = lazy(() => import('./pages/TaskForm').then(m => ({ default: m.NewTask })));
const TaskTemplates         = lazy(() => import('./pages/TaskTemplates').then(m => ({ default: m.TaskTemplates })));
const NewTaskTemplate       = lazy(() => import('./pages/TaskTemplateForm').then(m => ({ default: m.NewTaskTemplate })));
const EditTaskTemplate      = lazy(() => import('./pages/TaskTemplateForm').then(m => ({ default: m.EditTaskTemplate })));
const Housekeeping          = lazy(() => import('./pages/Housekeeping').then(m => ({ default: m.Housekeeping })));
const EditTask              = lazy(() => import('./pages/TaskForm').then(m => ({ default: m.EditTask })));
const ResetPassword        = lazy(() => import('./pages/ResetPassword').then(m => ({ default: m.ResetPassword })));

const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <NotificationProvider>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/reset-password" element={<ResetPassword />} />

              <Route element={<ProtectedRoute />}>
                <Route element={<AppLayout />}>
                  <Route index element={<Navigate to="/dashboard" replace />} />
                  <Route path="dashboard" element={<Dashboard />} />
                  <Route path="daily" element={<DailyOverview />} />
                  <Route element={<ProtectedRoute permission="websiteRequests.view" />}><Route path="website-requests" element={<WebsiteRequests />} /></Route>
                  <Route element={<ProtectedRoute permission="tasks.view" />}>
                    <Route path="tasks" element={<Tasks />} />
                    <Route path="tasks/:id" element={<TaskDetail />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="tasks.manage" />}>
                    <Route path="tasks/new" element={<NewTask />} />
                    <Route path="tasks/:id/edit" element={<EditTask />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="tasks.manage_templates" />}>
                    <Route path="tasks/recurring" element={<TaskTemplates />} />
                    <Route path="tasks/recurring/new" element={<NewTaskTemplate />} />
                    <Route path="tasks/recurring/:id" element={<EditTaskTemplate />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="rooms.view" />}><Route path="housekeeping" element={<Housekeeping />} /></Route>
                  <Route path="reservations" element={<Reservations />} />
                  <Route element={<ProtectedRoute permission="bookings.create" />}>
                    <Route path="reservations/new" element={<NewReservation />} />
                  </Route>
                  <Route path="reservations/:id" element={<BookingDetail />} />
                  <Route path="rooms" element={<Rooms />} />
                  <Route path="rooms/types" element={<RoomTypes />} />
                  <Route path="rooms/:id" element={<RoomDetail />} />
                  <Route path="guests" element={<Guests />} />
                  <Route path="guests/:id" element={<GuestProfile />} />
                  <Route path="invoices" element={<Invoices />} />
                  <Route path="payments" element={<Payments />} />
                  <Route path="invoices/:bookingId" element={<InvoiceView />} />
                  <Route path="invoices/document/:invoiceId" element={<InvoiceDocument />} />
                  <Route path="settings" element={<Settings />} />

                  <Route element={<ProtectedRoute permission="staff.view" />}>
                    <Route path="staff" element={<Staff />} />
                    <Route path="staff/:id" element={<StaffDetail />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="staff.create" />}>
                    <Route path="staff/new" element={<NewStaff />} />
                  </Route>
                  <Route path="account" element={<Account />} />
                  <Route element={<ProtectedRoute permission="expenses.view" />}>
                    <Route path="expenses" element={<Expenses />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="inventory.view" />}>
                    <Route path="inventory" element={<Inventory />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="inventory.count" />}>
                    <Route path="inventory/counts/:id" element={<InventoryCount />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="ledger.view_cash_accounts" />}>
                    <Route path="treasury" element={<Treasury />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="cash.count" />}>
                    <Route path="treasury/closings" element={<CashClosings />} />
                    <Route path="treasury/closings/:id" element={<CashClosing />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="ledger.view_reports" />}>
                    <Route path="reports" element={<Reports />} />
                    <Route path="kpi" element={<KpiLayout />}>
                      <Route index element={<KpiOccupancy />} />
                      <Route path="billing" element={<KpiBilling />} />
                      <Route path="profitability" element={<KpiProfitability />} />
                    </Route>
                  </Route>
                  <Route element={<ProtectedRoute permission="ledger.manage_accounts" />}>
                    <Route path="accounts" element={<Accounts />} />
                    <Route path="treasury-access" element={<TreasuryAccess />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="auditLogs.view" />}>
                    <Route path="audit-log" element={<AuditLog />} />
                  </Route>
                  <Route element={<ProtectedRoute permission="permissions.manage" />}>
                    <Route path="permissions" element={<Permissions />} />
                  </Route>
                </Route>
              </Route>

              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </Suspense>
        </NotificationProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
