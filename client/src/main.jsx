import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'

import './index.css'
import { AuthProvider, RequireAuth } from './auth'
import Layout from './components/Layout'

import Login from './pages/Login'
import Signup from './pages/Signup'
import Users from './pages/Users'
import Messages from './pages/Messages'
import { SystemDesignList, SystemDesignEditor } from './pages/SystemDesign'
import { SiteSurveyList, SiteSurveyEditor } from './pages/SiteSurvey'
import Dashboard from './pages/Dashboard'
import { ClientsList, ClientDetails } from './pages/Clients'
import LeadCapture, { LeadsList } from './pages/LeadCapture'
import SignWorksOrder from './pages/SignWorksOrder'
import { QuotationsList, QuotationCreate, QuotationEdit, QuotationDetails } from './pages/Quotations'
import { InstallationsList, InstallationDetails, InstallationCertification } from './pages/Installations'
import { SupportList, GrantsList, GrantSubmission } from './pages/Support'
import EasyPv, { EasyPvProject } from './pages/EasyPv'
import SalesPortal from './pages/SalesPortal'
import LeadScreening from './pages/LeadScreening'
import { SubcontractorsList, SubcontractorDetails } from './pages/Subcontractors'
import { WorksOrdersList, WorksOrderDetails } from './pages/WorksOrders'
import { ComplianceHub, StockInventory, VansTools, Engineers, DocumentsPage } from './pages/Operations'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          {/* Screen 5 doubles as the public website form -- no sign-in needed. */}
          <Route path="/lead-capture" element={<LeadCapture />} />
          {/* A subcontractor signing a works order from the link in its email -- no sign-in. */}
          <Route path="/sign/works-order/:token" element={<SignWorksOrder />} />

          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="clients" element={<ClientsList />} />
            <Route path="clients/:id" element={<ClientDetails />} />
            <Route path="leads" element={<LeadsList />} />
            <Route path="leads/new" element={<LeadScreening />} />
            <Route path="leads/:id" element={<LeadScreening />} />
            <Route path="sales" element={<SalesPortal />} />
            {/* Keyed: the two areas share their pages, so moving between them starts afresh. */}
            <Route path="subcontractors" element={<SubcontractorsList key="subcontractors" />} />
            <Route path="subcontractors/:id" element={<SubcontractorDetails key="subcontractors" />} />
            <Route path="scaffolders" element={<SubcontractorsList key="scaffolders" scaffolders />} />
            <Route path="scaffolders/:id" element={<SubcontractorDetails key="scaffolders" scaffolders />} />
            <Route path="quotations" element={<QuotationsList />} />
            <Route path="quotations/new" element={<QuotationCreate />} />
            <Route path="quotations/:id" element={<QuotationDetails />} />
            <Route path="quotations/:id/edit" element={<QuotationEdit />} />
            <Route path="easy-pv" element={<EasyPv />} />
            <Route path="easy-pv/projects/:id" element={<EasyPvProject />} />
            <Route path="installations" element={<InstallationsList />} />
            <Route path="installations/:id" element={<InstallationDetails />} />
            <Route path="installations/:id/certification" element={<InstallationCertification />} />
            <Route path="works-orders" element={<WorksOrdersList />} />
            <Route path="works-orders/:id" element={<WorksOrderDetails />} />
            <Route path="support" element={<SupportList />} />
            <Route path="grants" element={<GrantsList />} />
            <Route path="grants/:id" element={<GrantSubmission />} />
            <Route path="engineers" element={<Engineers />} />
            <Route path="site-survey" element={<SiteSurveyList />} />
            <Route path="site-survey/:id" element={<SiteSurveyEditor />} />
            <Route path="system-design" element={<SystemDesignList />} />
            <Route path="system-design/:id" element={<SystemDesignEditor />} />
            <Route path="compliance" element={<ComplianceHub />} />
            <Route path="documents" element={<DocumentsPage />} />
            <Route path="stock" element={<StockInventory />} />
            <Route path="vans" element={<VansTools />} />
            <Route path="users" element={<Users />} />
            <Route path="messages" element={<Messages />} />
            <Route path="messages/:id" element={<Messages />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
