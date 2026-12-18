import React, { useState } from 'react';
import { Form, Input, Button, Card, Typography, App as AntApp, Modal } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import ForgotPassword from './ForgotPassword';
import './Login.css';

const { Text } = Typography;

const Login = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [otpRequirementNotice, setOtpRequirementNotice] = useState(false);
  const [otpStep, setOtpStep] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [verificationId, setVerificationId] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [otpAuthUrl, setOtpAuthUrl] = useState('');
  const [accountLabel, setAccountLabel] = useState('');
  const [pendingCredentials, setPendingCredentials] = useState({ email: '', password: '' });
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleBackFromRecovery = () => {
    setShowForgotPassword(false);
    setOtpStep(false);
    setSetupRequired(false);
    setVerificationId('');
    setSetupKey('');
    setOtpAuthUrl('');
    setAccountLabel('');
    setPendingCredentials({ email: '', password: '' });
    setError('');
    setOtpRequirementNotice(false);
  };

  const onFinish = async (values) => {
    setLoading(true);
    setError('');
    setOtpRequirementNotice(false);
    try {
      const payload = otpStep
        ? {
            email: pendingCredentials.email,
            password: pendingCredentials.password,
            otp: values.otp,
            verificationId: verificationId || undefined
          }
        : values;

      const result = await login(payload);
      console.log('Login result:', result);
      if (!result.success) {
        if (result.requiresOtp) {
          setOtpStep(true);
          setSetupRequired(!!result.setupRequired);
          setVerificationId(result.verificationId || '');
          setSetupKey(result.setupKey || '');
          setOtpAuthUrl(result.otpAuthUrl || '');
          setAccountLabel(result.accountLabel || '');
          if (!otpStep) {
            setPendingCredentials({ email: values.email, password: values.password });
          }
          setError(result.message || 'Authenticator code is required');
          setOtpRequirementNotice(true);
        } else {
          setError(result.error || 'Login failed');
        }
      } else {
        // Login successful - redirect to dashboard
        console.log('Login successful, redirecting...');
        Modal.destroyAll();
        const demoSearch = new URLSearchParams(window.location.search)
          .get('demoMediationAlerts') === 'true'
          ? '?demoMediationAlerts=true'
          : '';
        navigate(`/${demoSearch}`, { replace: true });
      }
    } catch (error) {
      setError('Login failed');
    } finally {
      setLoading(false);
    }
  };

  if (showForgotPassword) {
    return <ForgotPassword onBack={handleBackFromRecovery} />;
  }

  return (
    <AntApp>
      <div className="login-container">
        <aside className="login-brand" aria-label="BarangayConnect Web Admin">
          <img
            src="/barangayconnect-logo.png"
            alt="BarangayConnect"
            className="login-brand-logo"
          />
          <span className="login-brand-label">WEB ADMIN PORTAL</span>
          <span className="login-brand-motto">
            Serving your community, one issue at a time
          </span>
        </aside>

        <Card className="login-card">
          <div className="login-header">
            <img
              src="/barangayconnect-logo.png"
              alt="BarangayConnect"
              className="login-card-logo"
            />
            <h1 className="login-title">Welcome back</h1>
            <Text className="login-subtitle">Sign in to access your admin account</Text>
          </div>
          
          <Form
            name="login"
            className="login-form"
            onFinish={onFinish}
            autoComplete="off"
            layout="vertical"
          >
            {!otpStep && (
              <>
                <Form.Item
                  name="email"
                  label="Email address"
                  rules={[
                    { required: true, message: 'Please input your email!' },
                    { type: 'email', message: 'Please input a valid email!' }
                  ]}
                >
                  <Input 
                    placeholder="name@example.com"
                    size="large"
                  />
                </Form.Item>

                <div className="login-password-heading">
                  <label htmlFor="login-password">Password</label>
                  <Button
                    type="link"
                    className="login-forgot-button"
                    onClick={() => setShowForgotPassword(true)}
                  >
                    Account recovery
                  </Button>
                </div>
                <Form.Item
                  name="password"
                  rules={[{ required: true, message: 'Please input your password!' }]}
                >
                  <Input.Password 
                    id="login-password"
                    placeholder="Enter your password"
                    size="large"
                  />
                </Form.Item>
              </>
            )}

            {otpStep && (
              <>
                {setupRequired && (
                  <div className="login-setup-notice">
                    <Text strong>Authenticator Setup Required</Text>
                    <div style={{ marginTop: 8 }}>
                      <Text type="secondary">1. Add this account to your authenticator app.</Text>
                    </div>
                    <div>
                      <Text type="secondary">2. Account: {accountLabel || 'Admin Account'}</Text>
                    </div>
                    <div>
                      <Text type="secondary">3. Secret Key: </Text>
                      <Text copyable={{ text: setupKey }}>{setupKey || 'N/A'}</Text>
                    </div>
                    {otpAuthUrl ? (
                      <div>
                        <a href={otpAuthUrl} target="_blank" rel="noreferrer">Open OTP Link</a>
                      </div>
                    ) : null}
                  </div>
                )}

                {error && (
                  <div className={otpRequirementNotice ? 'login-otp-notice' : 'login-error'}>
                    <Text>{error}</Text>
                  </div>
                )}

                <Form.Item
                  name="otp"
                  className="login-otp-field"
                  rules={[
                    { required: true, message: 'Please enter your authenticator code' },
                    { pattern: /^\d{6}$/, message: 'Code must be 6 digits' }
                  ]}
                >
                  <Input
                    prefix={<LockOutlined />}
                    placeholder="6-digit authenticator code"
                    size="large"
                    maxLength={6}
                  />
                </Form.Item>
              </>
            )}

            <Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                className="login-button"
                loading={loading}
                block
              >
                {otpStep ? 'Verify Authenticator Code' : 'Sign in to Dashboard'}
              </Button>
            </Form.Item>

            {otpStep && (
              <Form.Item>
                <Button
                  block
                  onClick={() => {
                    setOtpStep(false);
                    setSetupRequired(false);
                    setVerificationId('');
                    setSetupKey('');
                    setOtpAuthUrl('');
                    setAccountLabel('');
                    setPendingCredentials({ email: '', password: '' });
                    setError('');
                    setOtpRequirementNotice(false);
                  }}
                >
                  Back to Sign In
                </Button>
              </Form.Item>
            )}

            {otpStep && (
              <Form.Item>
                <Button
                  type="link"
                  block
                  onClick={() => {
                    setError('');
                    setShowForgotPassword(true);
                  }}
                >
                  Lost your authenticator? Use account recovery
                </Button>
              </Form.Item>
            )}
          </Form>
        
        {error && !otpStep && (
          <div className="login-error">
            <Text type="danger">{error}</Text>
          </div>
        )}
        
        <div className="login-footer">
          <Text>For barangay officials only</Text>
        </div>
        </Card>
      </div>
    </AntApp>
  );
};

export default Login;
