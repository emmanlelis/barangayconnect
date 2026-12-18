import { SafetyCertificateOutlined, UserAddOutlined } from '@ant-design/icons';
import { Card, Col, Row, Typography } from 'antd';
import { useLocation, useNavigate } from 'react-router-dom';
import UserManagement from './UserManagement';
import VerifyUsers from './VerifyUsers';

const { Text } = Typography;

const UserManagementHome = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const isVerifiedView = location.pathname.endsWith('/verified');

  const handleTileKeyDown = (event, path) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(path);
    }
  };

  return (
    <div style={{ padding: 24 }}>
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col xs={24} sm={12}>
          <Card
            hoverable
            title="Verify User"
            role="button"
            tabIndex={0}
            aria-pressed={!isVerifiedView}
            style={{
              backgroundColor: '#f3f0ff',
              borderColor: !isVerifiedView ? '#7367ff' : '#d8d2ff',
              height: '100%',
              borderWidth: !isVerifiedView ? 2 : 1
            }}
            onClick={() => navigate('/user-management/verify')}
            onKeyDown={(event) => handleTileKeyDown(event, '/user-management/verify')}
          >
            <UserAddOutlined style={{ fontSize: 28, color: '#7367ff', marginBottom: 12 }} />
            <Text>Review app account registrations and submitted identification documents.</Text>
          </Card>
        </Col>
        <Col xs={24} sm={12}>
          <Card
            hoverable
            title="Verified Account"
            role="button"
            tabIndex={0}
            aria-pressed={isVerifiedView}
            style={{
              backgroundColor: '#f6ffed',
              borderColor: isVerifiedView ? '#389e0d' : '#b7eb8f',
              height: '100%',
              borderWidth: isVerifiedView ? 2 : 1
            }}
            onClick={() => navigate('/user-management/verified')}
            onKeyDown={(event) => handleTileKeyDown(event, '/user-management/verified')}
          >
            <SafetyCertificateOutlined style={{ fontSize: 28, color: '#389e0d', marginBottom: 12 }} />
            <Text>Manage verified user accounts and resident information.</Text>
          </Card>
        </Col>
      </Row>
      {isVerifiedView ? <UserManagement /> : <VerifyUsers />}
    </div>
  );
};

export default UserManagementHome;
