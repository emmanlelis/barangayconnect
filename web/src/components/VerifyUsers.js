import { CheckCircleOutlined, CloseCircleOutlined, EyeOutlined } from '@ant-design/icons';
import { Button, Card, Col, Descriptions, Image, Input, Modal, Row, Space, Statistic, Table, Tag, Typography, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { adminAPI } from '../services/api';

const { Title, Text } = Typography;

const resolveDocumentUrl = (url) => {
  if (!url || /^https?:\/\//i.test(url)) return url;
  const apiOrigin = process.env.REACT_APP_API_URL
    ? process.env.REACT_APP_API_URL.replace(/\/api\/?$/, '')
    : `${window.location.protocol}//${window.location.hostname}:5000`;
  const normalizedPath = String(url).replace(/\\/g, '/');
  const localUploadsMatch = normalizedPath.match(/(?:^|\/)uploads\/([^/]+)$/i);
  if (localUploadsMatch) {
    return `${apiOrigin}/uploads/${encodeURIComponent(localUploadsMatch[1])}`;
  }
  return `${apiOrigin}${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`;
};

const VerifyUsers = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [section, setSection] = useState('pending');
  const [deniedUsers, setDeniedUsers] = useState(0);
  const [notes, setNotes] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [denialMode, setDenialMode] = useState(false);
  const [savingVerification, setSavingVerification] = useState(false);

  const loadUsers = useCallback(async () => {
    try {
      setLoading(true);
      const filters = section === 'denied'
        ? { filterType: 'denied', limit: 100 }
        : { filterType: 'verification', verificationStatus: 'pending', limit: 100 };
      const response = await adminAPI.getUsers(filters);
      if (response.data.success) {
        setUsers(response.data.data.users || []);
      } else {
        message.error(response.data.message || 'Failed to load user applications');
      }
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to load user applications');
    } finally {
      setLoading(false);
    }
  }, [section]);

  const loadDeniedUserCount = useCallback(async () => {
    try {
      const response = await adminAPI.getUserStats();
      if (response.data.success) {
        setDeniedUsers(response.data.data.deniedUsers || 0);
      } else {
        message.error(response.data.message || 'Failed to load denied-user count');
      }
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to load denied-user count');
    }
  }, []);

  useEffect(() => {
    loadUsers();
    loadDeniedUserCount();
  }, [loadDeniedUserCount, loadUsers]);

  const updateVerification = async (user, status, verificationNotes = '') => {
    if (status === 'rejected' && !verificationNotes.trim()) {
      message.error('Add a reason before denying this application');
      return;
    }

    try {
      setSavingVerification(true);
      await adminAPI.updateUserVerification(user._id, { status, notes: verificationNotes });
      message.success(status === 'verified' ? 'Account application approved' : 'Account application denied');
      setSelectedUser(null);
      setDenialMode(false);
      setNotes('');
      await Promise.all([loadUsers(), loadDeniedUserCount()]);
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to update user verification');
    } finally {
      setSavingVerification(false);
    }
  };

  const closeApplication = () => {
    setSelectedUser(null);
    setDenialMode(false);
    setNotes('');
  };

  const columns = [
    {
      title: 'Name',
      key: 'name',
      render: (_, user) => <Text strong>{user.firstName} {user.middleName || ''} {user.lastName}</Text>
    },
    {
      title: 'Review status',
      key: 'reviewStatus',
      render: (_, user) => {
        if (user.verificationStatus === 'pending' && user.hasUnresolvedDenial) {
          return <Tag color="orange">Resubmitted - Pending Review</Tag>;
        }
        if (user.verificationStatus === 'rejected') {
          return <Tag color="red">Denied</Tag>;
        }
        if (user.verificationStatus === 'needs_information') {
          return <Tag color="gold">Needs Information</Tag>;
        }
        return <Tag color="purple">Pending Review</Tag>;
      }
    },
    { title: 'Email', dataIndex: 'email', key: 'email' },
    { title: 'Phone', dataIndex: 'phoneNumber', key: 'phoneNumber' },
    {
      title: 'ID Document',
      key: 'idDocument',
      render: (_, user) => user.idDocumentUrl ? <Image width={56} height={40} style={{ objectFit: 'cover' }} src={resolveDocumentUrl(user.idDocumentUrl)} preview={{ mask: <EyeOutlined /> }} /> : <Tag color="orange">Missing</Tag>
    },
    {
      title: 'Actions',
      key: 'actions',
      render: (_, user) => (
        <Button icon={<EyeOutlined />} onClick={() => setSelectedUser(user)}>View</Button>
      )
    }
  ];

  return (
    <div>
      <Title level={3}>Verify Account</Title>
      <Text type="secondary">Review registration applications and submitted identification documents. Approved users can then set up TOTP and submit blotter requests.</Text>
      <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
        <Col xs={24} sm={12} lg={8} xl={6}>
          <Card>
            <Statistic title="Denied Users" value={deniedUsers} />
          </Card>
        </Col>
      </Row>
      <Space style={{ marginTop: 16 }}>
        <Button type={section === 'pending' ? 'primary' : 'default'} onClick={() => setSection('pending')}>
          Verify User
        </Button>
        <Button type={section === 'denied' ? 'primary' : 'default'} onClick={() => setSection('denied')}>
          Denied Accounts
        </Button>
      </Space>
      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="_id"
          columns={columns}
          dataSource={users}
          loading={loading}
          pagination={{ pageSize: 10 }}
          locale={{ emptyText: section === 'denied' ? 'No denied account applications' : 'No users awaiting verification' }}
        />
      </Card>
      <Modal
        title={selectedUser ? `Account Application: ${selectedUser.firstName} ${selectedUser.lastName}` : 'Account Application'}
        open={!!selectedUser}
        onCancel={closeApplication}
        width={900}
        footer={selectedUser ? [
          <Button key="close" onClick={closeApplication} disabled={savingVerification}>Close</Button>,
          section === 'pending' && (denialMode ? (
            <Button
              key="deny"
              danger
              loading={savingVerification}
              disabled={!notes.trim()}
              onClick={() => updateVerification(selectedUser, 'rejected', notes)}
            >
              Confirm Denial
            </Button>
          ) : (
            <Button
              key="deny"
              danger
              icon={<CloseCircleOutlined />}
              disabled={savingVerification}
              onClick={() => {
                setNotes('');
                setDenialMode(true);
              }}
            >
              Deny
            </Button>
          )),
          section === 'pending' && !denialMode && (
            <Button
              key="approve"
              type="primary"
              icon={<CheckCircleOutlined />}
              loading={savingVerification}
              onClick={() => updateVerification(selectedUser, 'verified')}
            >
              Approve
            </Button>
          ),
        ] : null}
      >
        {selectedUser && (
          <>
            <Descriptions bordered column={2} size="small">
              <Descriptions.Item label="First name">{selectedUser.firstName || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Middle name">{selectedUser.middleName || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Last name">{selectedUser.lastName || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Email">{selectedUser.email || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Phone number">{selectedUser.phoneNumber || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Date of birth">
                {selectedUser.dateOfBirth ? new Date(selectedUser.dateOfBirth).toLocaleDateString() : 'N/A'}
              </Descriptions.Item>
              <Descriptions.Item label="Occupation">{selectedUser.occupation || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Barangay">{selectedUser.address?.barangay || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Purok">{selectedUser.address?.purok || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Street">{selectedUser.address?.street || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="City">{selectedUser.address?.city || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Province">{selectedUser.address?.province || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Zip code">{selectedUser.address?.zipCode || 'N/A'}</Descriptions.Item>
              <Descriptions.Item label="Submitted">
                {selectedUser.createdAt ? new Date(selectedUser.createdAt).toLocaleString() : 'N/A'}
              </Descriptions.Item>
              {selectedUser.verificationNotes && (
                <Descriptions.Item label="Review note" span={2}>{selectedUser.verificationNotes}</Descriptions.Item>
              )}
            </Descriptions>

            <Space align="start" size="large" wrap style={{ marginTop: 20 }}>
              <div>
                <Text strong>Profile picture</Text>
                <div style={{ marginTop: 8 }}>
                  {selectedUser.profilePicture ? (
                    <Image
                      width={160}
                      height={140}
                      style={{ objectFit: 'cover' }}
                      src={resolveDocumentUrl(selectedUser.profilePicture)}
                    />
                  ) : <Text type="secondary">Not provided</Text>}
                </div>
              </div>
              <div>
                <Text strong>Valid ID document *</Text>
                <div style={{ marginTop: 8 }}>
                  {selectedUser.idDocumentUrl ? (
                    <Image
                      width={300}
                      style={{ maxHeight: 220, objectFit: 'contain' }}
                      src={resolveDocumentUrl(selectedUser.idDocumentUrl)}
                    />
                  ) : <Tag color="orange">Missing</Tag>}
                </div>
              </div>
            </Space>

            {denialMode && (
              <div style={{ marginTop: 20 }}>
                <Text strong>Reason for denial (required)</Text>
                <Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
                  The applicant will see this reason and can resubmit their application.
                </Text>
                <Input.TextArea
                  rows={4}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Explain why this application is being denied"
                  maxLength={1000}
                  showCount
                  style={{ marginTop: 8 }}
                />
              </div>
            )}
          </>
        )}
      </Modal>
    </div>
  );
};

export default VerifyUsers;
