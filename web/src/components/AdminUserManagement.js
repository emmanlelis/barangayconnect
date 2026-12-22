import React, { useState } from 'react';
import { Card, Typography, Descriptions, Form, Input, Button, message, Row, Col, Space } from 'antd';
import { CloseOutlined, EditOutlined, LockOutlined, LogoutOutlined, SaveOutlined } from '@ant-design/icons';
import { useAuth } from '../contexts/AuthContext';
import { authAPI } from '../services/api';

const { Text } = Typography;

const AdminUserManagement = () => {
  const { user, logout, updateAdminProfile } = useAuth();
  const [form] = Form.useForm();
  const [profileForm] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileSubmitting, setProfileSubmitting] = useState(false);

  const handleEditProfile = () => {
    profileForm.setFieldsValue({
      firstName: user?.firstName || '',
      lastName: user?.lastName || '',
      phoneNumber: user?.phoneNumber || '',
      currentPassword: ''
    });
    setProfileEditing(true);
  };

  const handleCancelProfileEdit = () => {
    profileForm.resetFields();
    setProfileEditing(false);
  };

  const handleUpdateProfile = async (values) => {
    try {
      setProfileSubmitting(true);
      const response = await authAPI.updateAdminProfile({
        firstName: values.firstName,
        lastName: values.lastName,
        phoneNumber: values.phoneNumber,
        currentPassword: values.currentPassword
      });
      const updatedAdmin = response.data?.data?.admin;
      if (!response.data?.success || !updatedAdmin) {
        throw new Error(response.data?.message || 'Failed to update admin account details');
      }

      updateAdminProfile(updatedAdmin);
      message.success(response.data.message || 'Admin account details updated successfully');
      profileForm.resetFields();
      setProfileEditing(false);
    } catch (error) {
      message.error(error.response?.data?.message || error.message || 'Failed to update admin account details');
    } finally {
      setProfileSubmitting(false);
    }
  };

  const handleChangePassword = async (values) => {
    try {
      setSubmitting(true);
      const response = await authAPI.changeAdminPassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
        otp: values.otp
      });

      if (response.data.success) {
        message.success('Admin password changed successfully');
        form.resetFields();
      } else {
        message.error(response.data.message || 'Failed to change password');
      }
    } catch (error) {
      message.error(error.response?.data?.message || 'Failed to change password');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ padding: '24px' }}>
      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        <Col span={24}>
          <Text type="secondary">
            Manage admin account credentials and reset your admin password.
          </Text>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card
            title="Admin Account Details"
            extra={(
              <Space>
                {!profileEditing && (
                  <Button icon={<EditOutlined />} onClick={handleEditProfile}>
                    Edit
                  </Button>
                )}
                <Button danger type="text" icon={<LogoutOutlined />} onClick={logout}>
                  Log out
                </Button>
              </Space>
            )}
          >
            <Form form={profileForm} layout="vertical" onFinish={handleUpdateProfile} autoComplete="off">
              <Descriptions column={1} size="small" bordered>
                <Descriptions.Item label="Name">
                  {profileEditing ? (
                    <Row gutter={8}>
                      <Col xs={24} sm={12}>
                        <Form.Item
                          name="firstName"
                          rules={[{ required: true, whitespace: true, message: 'Enter the first name' }]}
                          style={{ marginBottom: 0 }}
                        >
                          <Input maxLength={50} placeholder="First name" disabled={profileSubmitting} />
                        </Form.Item>
                      </Col>
                      <Col xs={24} sm={12}>
                        <Form.Item
                          name="lastName"
                          rules={[{ required: true, whitespace: true, message: 'Enter the last name' }]}
                          style={{ marginBottom: 0 }}
                        >
                          <Input maxLength={50} placeholder="Last name" disabled={profileSubmitting} />
                        </Form.Item>
                      </Col>
                    </Row>
                  ) : (
                    `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'N/A'
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="Email">
                  {user?.email || 'N/A'}
                </Descriptions.Item>
                <Descriptions.Item label="Contact Number">
                  {profileEditing ? (
                    <Form.Item
                      name="phoneNumber"
                      rules={[{ required: true, whitespace: true, message: 'Enter the contact number' }]}
                      style={{ marginBottom: 0 }}
                    >
                      <Input maxLength={40} placeholder="Contact number" disabled={profileSubmitting} />
                    </Form.Item>
                  ) : (
                    user?.phoneNumber || 'N/A'
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="Position">
                  {user?.position || 'N/A'}
                </Descriptions.Item>
                <Descriptions.Item label="Department">
                  {user?.department || 'N/A'}
                </Descriptions.Item>
              </Descriptions>
              {profileEditing && (
                <>
                  <Form.Item
                    name="currentPassword"
                    label="Admin Password"
                    rules={[{ required: true, message: 'Enter your admin password to confirm these changes' }]}
                    style={{ marginTop: 16 }}
                  >
                    <Input.Password
                      autoComplete="current-password"
                      placeholder="Enter your current password"
                      disabled={profileSubmitting}
                    />
                  </Form.Item>
                  <Space>
                    <Button
                      type="primary"
                      icon={<SaveOutlined />}
                      htmlType="submit"
                      loading={profileSubmitting}
                    >
                      Save Changes
                    </Button>
                    <Button
                      icon={<CloseOutlined />}
                      onClick={handleCancelProfileEdit}
                      disabled={profileSubmitting}
                    >
                      Cancel
                    </Button>
                  </Space>
                </>
              )}
            </Form>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card title="Reset Admin Password">
            <Form
              form={form}
              layout="vertical"
              onFinish={handleChangePassword}
              autoComplete="off"
            >
              <Form.Item
                name="currentPassword"
                label="Current Password"
                rules={[{ required: true, message: 'Please enter your current password' }]}
              >
                <Input.Password placeholder="Enter current password" />
              </Form.Item>

              <Form.Item
                name="newPassword"
                label="New Password"
                rules={[
                  { required: true, message: 'Please enter a new password' },
                  { min: 6, message: 'Password must be at least 6 characters' }
                ]}
              >
                <Input.Password placeholder="Enter new password" />
              </Form.Item>

              <Form.Item
                name="confirmPassword"
                label="Confirm New Password"
                dependencies={['newPassword']}
                rules={[
                  { required: true, message: 'Please confirm your new password' },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue('newPassword') === value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error('Passwords do not match'));
                    }
                  })
                ]}
              >
                <Input.Password placeholder="Confirm new password" />
              </Form.Item>

              <Form.Item
                name="otp"
                label="Authenticator Code"
                rules={[
                  { required: true, message: 'Please enter your authenticator code' },
                  { pattern: /^\d{6}$/, message: 'Code must be 6 digits' }
                ]}
              >
                <Input placeholder="Enter 6-digit code" maxLength={6} />
              </Form.Item>

              <Button
                type="primary"
                icon={<LockOutlined />}
                htmlType="submit"
                loading={submitting}
                block
              >
                Update Password
              </Button>
            </Form>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default AdminUserManagement;
