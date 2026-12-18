import { BellOutlined } from '@ant-design/icons';
import { Alert, Badge, Button, Dropdown, Empty, List, Spin, Tag, Typography, message } from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { adminAPI } from '../services/api';
import { createMediationAlertPreviewNotifications } from '../utils/mediationAlertPreview';

const { Text } = Typography;

const NotificationBell = () => {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const demoPreviewEnabled = new URLSearchParams(window.location.search)
    .get('demoMediationAlerts') === 'true';

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const response = await adminAPI.getNotifications();
      if (!response.data?.success || !Array.isArray(response.data.data)) {
        throw new Error(response.data?.message || 'Unexpected notification response');
      }
      setNotifications(response.data.data);
    } catch (error) {
      console.error('Failed to load admin notifications:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (demoPreviewEnabled) {
      setNotifications(createMediationAlertPreviewNotifications());
      return undefined;
    }

    loadNotifications();
    const intervalId = window.setInterval(loadNotifications, 30000);
    return () => window.clearInterval(intervalId);
  }, [demoPreviewEnabled, loadNotifications]);

  const markAsRead = async (notificationId) => {
    try {
      await adminAPI.markNotificationRead(notificationId);
      await loadNotifications();
    } catch (error) {
      console.error('Failed to mark notification as read:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to mark notification as read');
    }
  };

  const clearAll = async () => {
    try {
      await adminAPI.clearAllNotifications();
      setNotifications([]);
    } catch (error) {
      console.error('Failed to clear notifications:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to clear notifications');
    }
  };

  const unreadCount = notifications.filter((notification) => !notification.read).length;
  const dropdownContent = (
    <div style={{ width: 360, maxHeight: 420, overflowY: 'auto', background: '#fff', borderRadius: 8, boxShadow: '0 6px 16px rgba(0,0,0,.12)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #f0f0f0' }}>
        <Text strong>Notifications</Text>
        <Button
          type="link"
          size="small"
          disabled={demoPreviewEnabled || notifications.length === 0}
          title={demoPreviewEnabled ? 'Clear all is disabled in demo preview mode' : undefined}
          onClick={clearAll}
        >
          Clear all
        </Button>
      </div>
      {demoPreviewEnabled && (
        <Alert
          type="info"
          showIcon
          message="Demo preview"
          description="Sample alerts only. They are shown in this browser and are not saved to production."
          style={{ margin: 12, marginBottom: 0 }}
        />
      )}
      {loading ? (
        <div style={{ padding: 24, textAlign: 'center' }}>
          <Spin size="small" />
        </div>
      ) : notifications.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No notifications" style={{ padding: 24 }} />
      ) : (
        <List
          size="small"
          dataSource={notifications}
          renderItem={(notification) => {
            const isRead = notification.read === true || notification.isRead === true;
            const isDemoPreview = notification.isDemoPreview === true;
            return (
              <List.Item
                onClick={() => !isRead && !isDemoPreview && markAsRead(notification._id)}
                style={{
                  cursor: isRead || isDemoPreview ? 'default' : 'pointer',
                  padding: '12px 16px',
                  background: isRead ? '#fff' : '#f6f8ff'
                }}
              >
                <List.Item.Meta
                  title={<Text strong>{notification.title}</Text>}
                  description={
                    <>
                      <div>{notification.message}</div>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {notification.createdAt ? new Date(notification.createdAt).toLocaleString() : ''}
                      </Text>
                    </>
                  }
                />
                {isDemoPreview
                  ? <Tag color="gold">DEMO</Tag>
                  : !isRead && <Tag color="purple">New</Tag>}
              </List.Item>
            );
          }}
        />
      )}
    </div>
  );

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomRight"
      dropdownRender={() => dropdownContent}
    >
      <Badge count={unreadCount} overflowCount={99}>
        <Button
          type="text"
          className="admin-notification-button"
          icon={<BellOutlined style={{ color: '#fff', fontSize: 24 }} />}
          aria-label="Notifications"
          style={{ width: 48, height: 48 }}
        />
      </Badge>
    </Dropdown>
  );
};

export default NotificationBell;
