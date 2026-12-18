import {
  BookOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  DashboardOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  FileAddOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  MailOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  TeamOutlined,
  UserAddOutlined,
  UserOutlined
} from '@ant-design/icons';
import { App as AntApp, Badge, Layout, Menu, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import AdminUserManagement from './components/AdminUserManagement';
import BlotterManagement from './components/BlotterManagement';
import CalendarSchedule from './components/CalendarSchedule';
import Dashboard from './components/Dashboard';
import Documents from './components/Documents';
import KatarungangPambarangay from './components/KatarungangPambarangay';
import Login from './components/Login';
import MailSettings from './components/MailSettings';
import ManualComplaint from './components/ManualComplaint';
import NotificationBell from './components/NotificationBell';
import UserManagementHome from './components/UserManagementHome';
import { useAuth } from './contexts/AuthContext';
import { adminAPI } from './services/api';

const { Content, Header, Sider } = Layout;
const { Title } = Typography;

const getSectionHeader = (pathname) => {
  const sections = [
    ['/blotters/closed/record-purpose', 'Record Purposes Only', <FileTextOutlined />],
    ['/blotters/closed/certificate-action', 'Certificate to File Action', <SafetyCertificateOutlined />],
    ['/blotters/closed/no-show', 'No Show Blotters', <ExclamationCircleOutlined />],
    ['/blotters/closed/resolved', 'Resolved Blotters', <CheckCircleOutlined />],
    ['/blotters/ongoing/pangkat', 'Pangkat Tagapagkasundo', <TeamOutlined />],
    ['/blotters/ongoing', 'Ongoing Blotters', <SyncOutlined />],
    ['/blotters/recently-deleted', 'Recently Deleted Blotters', <DeleteOutlined />],
    ['/blotters/closed', 'Closed Blotters', <FolderOpenOutlined />],
    ['/blotters/new', 'New App Blotters', <FileAddOutlined />],
    ['/blotters', 'All Blotters', <FileTextOutlined />],
    ['/user-management/verify', 'Verify Accounts', <UserAddOutlined />],
    ['/user-management/verified', 'Verified Accounts', <SafetyCertificateOutlined />],
    ['/user-management', 'User Management', <TeamOutlined />],
    ['/manual-blotter', 'Log a Blotter', <FileAddOutlined />],
    ['/calendar-schedule', 'Calendar Schedule', <CalendarOutlined />],
    ['/documents', 'Documents', <FileTextOutlined />],
    ['/mail-settings', 'Mail Settings', <MailOutlined />],
    ['/admin-user-management', 'Admin User Management', <UserOutlined />],
    ['/katarungang-pambarangay', 'Katarungang Pambarangay', <BookOutlined />],
  ];

  const section = sections.find(([path]) => pathname === path || pathname.startsWith(`${path}/`));
  return section
    ? { title: section[1], icon: section[2] }
    : { title: 'Dashboard', icon: <DashboardOutlined /> };
};

function App() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [openKeys, setOpenKeys] = useState(['blotter-management']);
  const [newAppBlotterCount, setNewAppBlotterCount] = useState(0);
  const [pendingVerificationCount, setPendingVerificationCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let isActive = true;
    const loadSidebarCounts = async () => {
      try {
        const response = await adminAPI.getBlotters({ filterType: 'new' });
        if (!response.data?.success || !Array.isArray(response.data.data)) {
          throw new Error(response.data?.message || 'Unexpected response while loading new blotter count');
        }
        if (isActive) {
          setNewAppBlotterCount(response.data.data.length);
        }
      } catch (error) {
        if (isActive) {
          console.error('Failed to load new app blotter count:', error.response?.data?.message || error.message);
        }
      }

      try {
        const response = await adminAPI.getUsers({ verificationStatus: 'pending', limit: 1 });
        const count = response.data?.data?.pagination?.count;
        if (!response.data?.success || !Number.isFinite(count)) {
          throw new Error(response.data?.message || 'Unexpected response while loading pending account verification count');
        }
        if (isActive) {
          setPendingVerificationCount(count);
        }
      } catch (error) {
        if (isActive) {
          console.error('Failed to load pending account verification count:', error.response?.data?.message || error.message);
        }
      }
    };

    loadSidebarCounts();
    const intervalId = window.setInterval(loadSidebarCounts, 30000);

    return () => {
      isActive = false;
      window.clearInterval(intervalId);
    };
  }, [isAuthenticated]);

  // Determine which menu items should be open based on current pathname
  useEffect(() => {
    const path = location.pathname;
    const keysToOpen = [];

    if (path.startsWith('/blotters')) {
      keysToOpen.push('blotter-management');
      
      if (path.startsWith('/blotters/ongoing')) {
        keysToOpen.push('/blotters/ongoing');
      } else if (path.startsWith('/blotters/closed')) {
        keysToOpen.push('/blotters/closed');
      }
    }

    if (keysToOpen.length > 0) {
      setOpenKeys(keysToOpen);
    }
  }, [location.pathname]);

  const selectedMenuKey = location.pathname.startsWith('/blotters/ongoing')
    ? '/blotters/ongoing'
    : location.pathname.startsWith('/user-management')
      ? '/user-management'
      : location.pathname;
  const sectionHeader = getSectionHeader(location.pathname);

  if (isLoading) {
    return (
      <Layout style={{ minHeight: '100vh' }}>
        <Content style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <div>Loading...</div>
        </Content>
      </Layout>
    );
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  return (
    <AntApp>
      <Layout className="admin-shell">
        <Sider
          className="admin-sidebar"
          width={240}
          theme="dark"
          style={{ borderRight: 0 }}
        >
          <div style={{ padding: '18px 16px 14px', display: 'flex', justifyContent: 'center' }}>
            <img
              src="/barangayconnect-logo.png"
              alt="BarangayConnect"
              style={{ width: '100%', maxWidth: 170, height: 'auto', display: 'block' }}
            />
          </div>
          <Menu
            theme="dark"
            mode="inline"
            selectedKeys={[selectedMenuKey]}
            openKeys={openKeys}
            onOpenChange={setOpenKeys}
            items={[
              {
                key: '/',
                icon: <DashboardOutlined />,
                label: 'Dashboard',
              },
              {
                key: '/manual-blotter',
                icon: <FileTextOutlined />,
                label: 'Log a Blotter',
              },
              {
                key: 'blotter-management',
                icon: <FileTextOutlined />,
                label: 'Blotter Management',
                children: [
                  {
                    key: '/blotters',
                    label: 'All Blotters',
                  },
                  {
                    key: '/blotters/new',
                    label: (
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingRight: 12, boxSizing: 'border-box' }}>
                        <span>New App Blotters</span>
                        {newAppBlotterCount > 0 && (
                          <Badge count={newAppBlotterCount} size="small" overflowCount={99}>
                            <span style={{ display: 'inline-block', width: 1, height: 1 }} />
                          </Badge>
                        )}
                      </span>
                    ),
                  },
                  {
                    key: '/blotters/ongoing',
                    label: 'Ongoing Blotters',
                  },
                  {
                    key: '/blotters/closed',
                    label: 'Closed Blotters',
                    children: [
                      {
                        key: '/blotters/closed/no-show',
                        label: 'No Show Blotters',
                      },
                      {
                        key: '/blotters/closed/resolved',
                        label: 'Resolved Blotters',
                      },
                      {
                        key: '/blotters/closed/certificate-action',
                        label: 'Certificate to File Action',
                      },
                      {
                        key: '/blotters/closed/record-purpose',
                        label: 'Record Purposes Only',
                      },
                    ],
                  },
                  {
                    key: '/blotters/recently-deleted',
                    label: 'Recently Deleted Blotters',
                  },
                ],
              },
              {
                key: '/user-management',
                icon: <UserOutlined />,
                label: (
                  <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingRight: 12, boxSizing: 'border-box' }}>
                    <span>User Management</span>
                    {pendingVerificationCount > 0 && (
                      <Badge count={pendingVerificationCount} size="small" overflowCount={99}>
                        <span style={{ display: 'inline-block', width: 1, height: 1 }} />
                      </Badge>
                    )}
                  </span>
                ),
              },
              {
                key: '/calendar-schedule',
                icon: <CalendarOutlined />,
                label: 'Calendar Schedule',
              },
              {
                key: '/documents',
                icon: <FileTextOutlined />,
                label: 'Documents',
              },
              {
                key: '/mail-settings',
                icon: <MailOutlined />,
                label: 'Mail Settings',
              },
              {
                key: '/admin-user-management',
                icon: <UserOutlined />,
                label: 'Admin User Management',
              },
              {
                key: '/katarungang-pambarangay',
                icon: <BookOutlined />,
                label: 'Katarungang Pambarangay',
              },
            ]}
            onClick={({ key }) => {
              navigate(key);
            }}
          />
        </Sider>
        <Layout className="admin-main-layout">
          <Header className="admin-topbar">
            <Title level={4} className="admin-topbar-title">
              <span className="admin-topbar-section-icon" aria-hidden="true">{sectionHeader.icon}</span>
              <span>{sectionHeader.title}</span>
            </Title>
            <NotificationBell />
          </Header>
          <Content className="admin-content">
            <Routes>
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/" element={<Dashboard />} />
              <Route path="/blotters" element={<BlotterManagement filterType="all" />} />
              <Route path="/blotters/new" element={<BlotterManagement filterType="new" />} />
              <Route path="/blotters/anonymous" element={<Navigate to="/blotters" replace />} />
              <Route path="/blotters/ongoing" element={<BlotterManagement filterType="ongoing" />} />
              <Route path="/blotters/ongoing/pangkat" element={<BlotterManagement filterType="lupon" />} />
              <Route path="/blotters/ongoing/new" element={<Navigate to="/blotters/ongoing" replace />} />
              <Route path="/blotters/ongoing/no-mediation" element={<Navigate to="/blotters/ongoing" replace />} />
              <Route path="/blotters/ongoing/2nd-mediation" element={<Navigate to="/blotters/ongoing" replace />} />
              <Route path="/blotters/ongoing/3rd-mediation" element={<Navigate to="/blotters/ongoing" replace />} />
              <Route path="/blotters/closed" element={<BlotterManagement filterType="closed" />} />
              <Route path="/blotters/closed/no-show" element={<BlotterManagement filterType="no-show" />} />
              <Route path="/blotters/closed/resolved" element={<BlotterManagement filterType="resolved" />} />
              <Route path="/blotters/closed/certificate-action" element={<BlotterManagement filterType="certificate-action" />} />
              <Route path="/blotters/closed/record-purpose" element={<BlotterManagement filterType="record-purpose" />} />
              <Route path="/blotters/closed/pangkat" element={<Navigate to="/blotters/ongoing/pangkat" replace />} />
              <Route path="/blotters/lupon" element={<Navigate to="/blotters/ongoing/pangkat" replace />} />
              <Route path="/blotters/recently-deleted" element={<BlotterManagement filterType="recently-deleted" />} />
              <Route path="/user-management" element={<UserManagementHome />} />
              <Route path="/user-management/verify" element={<UserManagementHome />} />
              <Route path="/user-management/verified" element={<UserManagementHome />} />
              <Route path="/verify-users" element={<Navigate to="/user-management" replace />} />
              <Route path="/manual-blotter" element={<ManualComplaint />} />
              <Route path="/calendar-schedule" element={<CalendarSchedule />} />
              <Route path="/documents" element={<Documents />} />
              <Route path="/mail-settings" element={<MailSettings />} />
              <Route path="/admin-user-management" element={<AdminUserManagement />} />
              <Route path="/katarungang-pambarangay" element={<KatarungangPambarangay />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Content>
        </Layout>
      </Layout>
    </AntApp>
  );
}

export default App;
