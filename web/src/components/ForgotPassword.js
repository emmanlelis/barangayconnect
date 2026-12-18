import React, { useState } from 'react';
import { Form, Input, Button, Card, Typography, App as AntApp } from 'antd';
import { UserOutlined, LockOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import api from '../services/api';
import './Login.css';

const { Title, Text } = Typography;

const ForgotPassword = ({ onBack }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(1);
  const [identifier, setIdentifier] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [form] = Form.useForm();

  const onRequestReset = async (values) => {
    setLoading(true);
    setError('');
    try {
      const response = await api.post('/auth/forgot-password', { identifier: values.identifier });

      if (response.data.success) {
        setIdentifier(values.identifier);
        setStep(2);
        setSuccessMessage(
          response.data.message
          || 'If an active admin account matches this email, a recovery code has been sent.'
        );
        form.resetFields();
      } else {
        setError(response.data.message || 'Failed to start password reset');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to start password reset');
    } finally {
      setLoading(false);
    }
  };

  const onResetPassword = async (values) => {
    setLoading(true);
    setError('');
    try {
      if (values.newPassword !== values.confirmPassword) {
        setError('Passwords do not match');
        setLoading(false);
        return;
      }

      const response = await api.post('/auth/reset-password', {
        identifier,
        otp: values.otp,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword
      });

      if (response.data.success) {
        localStorage.removeItem('adminToken');
        setSuccessMessage('Password reset. You will set up your authenticator again after signing in.');
        setTimeout(() => {
          onBack();
        }, 3500);
      } else {
        setError(response.data.message || 'Failed to reset password');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AntApp>
      <div className="login-container">
        <Card className="login-card">
          <div className="login-header">
            <Title level={2}>Admin Account Recovery</Title>
            <Text type="secondary">
              {step === 1
                ? 'Recover a forgotten password or replace a lost authenticator.'
                : 'Enter the email code and choose a new password. Your authenticator will be reset.'}
            </Text>
          </div>

          {successMessage && (
            <div style={{ marginBottom: 16, padding: 12, backgroundColor: '#f6ffed', border: '1px solid #b7eb8f', borderRadius: 4 }}>
              <Text type="success">{successMessage}</Text>
            </div>
          )}

          {error && (
            <div style={{ marginBottom: 16, padding: 12, backgroundColor: '#fff2f0', border: '1px solid #ffccc7', borderRadius: 4 }}>
              <Text type="danger">{error}</Text>
            </div>
          )}

          {step === 1 ? (
            <Form
              form={form}
              onFinish={onRequestReset}
              autoComplete="off"
            >
              <Form.Item
                name="identifier"
                rules={[
                  { required: true, message: 'Please enter your admin email' },
                  { type: 'email', message: 'Please enter a valid email' }
                ]}
              >
                <Input
                  prefix={<UserOutlined />}
                  placeholder="Registered admin email"
                  size="large"
                  disabled={loading}
                />
              </Form.Item>

              <Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  loading={loading}
                  block
                  className="login-button"
                >
                  Continue
                </Button>
              </Form.Item>

              <Form.Item>
                <Button
                  block
                  icon={<ArrowLeftOutlined />}
                  onClick={onBack}
                  disabled={loading}
                >
                  Back to Login
                </Button>
              </Form.Item>
            </Form>
          ) : (
            <Form
              form={form}
              onFinish={onResetPassword}
              autoComplete="off"
            >
              <Form.Item
                name="otp"
                rules={[
                  { required: true, message: 'Please enter the email recovery code' },
                  { pattern: /^\d{6}$/, message: 'Recovery code must be 6 digits' }
                ]}
              >
                <Input
                  prefix={<LockOutlined />}
                  placeholder="6-digit email recovery code"
                  size="large"
                  maxLength={6}
                  disabled={loading}
                />
              </Form.Item>

              <Form.Item
                name="newPassword"
                rules={[
                  { required: true, message: 'Please enter your new password' },
                  { min: 6, message: 'Password must be at least 6 characters' }
                ]}
              >
                <Input.Password
                  prefix={<LockOutlined />}
                  placeholder="New Password"
                  size="large"
                  disabled={loading}
                />
              </Form.Item>

              <Form.Item
                name="confirmPassword"
                rules={[
                  { required: true, message: 'Please confirm your password' }
                ]}
              >
                <Input.Password
                  prefix={<LockOutlined />}
                  placeholder="Confirm Password"
                  size="large"
                  disabled={loading}
                />
              </Form.Item>

              <Form.Item>
                <Button
                  type="primary"
                  htmlType="submit"
                  loading={loading}
                  block
                  className="login-button"
                >
                  Reset Password and Authenticator
                </Button>
              </Form.Item>

              <Form.Item>
                <Button
                  block
                  icon={<ArrowLeftOutlined />}
                  onClick={() => {
                    setStep(1);
                    setError('');
                    setSuccessMessage('');
                    form.resetFields();
                  }}
                  disabled={loading}
                >
                  Back
                </Button>
              </Form.Item>
            </Form>
          )}

          <div className="login-footer">
            <Text type="secondary">
              If you no longer have access to your registered email, contact your system administrator.
            </Text>
          </div>
        </Card>
      </div>
    </AntApp>
  );
};

export default ForgotPassword;
