import { useEffect, useState } from 'react';
import {
    Alert,
    Image,
    Platform,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { resolveApiAssetUrl, userAPI } from '../services/api';

const DashboardTile = ({ title, description, icon, color, onPress, disabled = false }) => (
  <TouchableOpacity
    style={[styles.tile, { backgroundColor: color }, disabled && styles.tileDisabled]}
    onPress={onPress}
    disabled={disabled}
    accessibilityState={{ disabled }}
    activeOpacity={0.8}
  >
    <Text style={styles.tileIcon}>{icon}</Text>
    <Text style={styles.tileTitle}>{title}</Text>
    <Text style={styles.tileDescription}>{description}</Text>
  </TouchableOpacity>
);

const DashboardStat = ({ title, value, onPress, theme }) => (
  <TouchableOpacity
    style={[styles.statItem, { backgroundColor: theme.background, borderColor: theme.border }]}
    onPress={onPress}
    activeOpacity={0.8}
  >
    <View style={[styles.statAccent, { backgroundColor: theme.accent }]} />
    <Text style={[styles.statNumber, { color: theme.accent }]}>{value}</Text>
    <Text style={styles.statLabel}>{title}</Text>
  </TouchableOpacity>
);

const HomeScreen = ({ navigation }) => {
  const { user, logout, refreshProfile } = useAuth();
  const isVerified = user?.isVerified === true && user?.verificationStatus === 'verified';
  const isApplicationRejected = user?.verificationStatus === 'rejected';
  const [stats, setStats] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    refreshProfile();
    loadUserStats();
  }, []);

  const loadUserStats = async () => {
    try {
      const response = await userAPI.getStats();
      if (response.success) {
        setStats(response.data.statistics);
      }
    } catch (error) {
      console.error('Error loading stats:', error);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([loadUserStats(), refreshProfile()]);
    setRefreshing(false);
  };

  const handleLogout = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            const result = await logout();
            if (!result.success) {
              Alert.alert('Error', 'Failed to logout');
            }
          },
        },
      ]
    );
  };

  const handleNotifications = () => {
    navigation.navigate('Notifications');
  };

  const openStatSection = (section, params = {}) => {
    navigation.navigate(section, params);
  };

  const statCards = stats ? [
    {
      title: 'All Blotters',
      value: stats.totalBlotters ?? stats.totalComplaints ?? 0,
      route: 'Status',
      params: { initialFilter: 'All' },
      theme: { background: '#eef4ff', border: '#c9d8ff', accent: '#2457d6' },
    },
    {
      title: 'Ongoing Blotters',
      value: stats.ongoingBlotters ?? stats.inProgressBlotters ?? 0,
      route: 'Status',
      params: { initialFilter: 'Ongoing' },
      theme: { background: '#ecfdf3', border: '#bbf7d0', accent: '#15803d' },
    },
    {
      title: 'Closed Blotters',
      value: stats.closedBlotters ?? ((stats.closedResolvedBlotters || 0) + (stats.closedNoShowBlotters || 0)),
      route: 'Status',
      params: { initialFilter: 'Closed' },
      theme: { background: '#f5f3ff', border: '#ddd6fe', accent: '#7c3aed' },
    },
    {
      title: 'My Received Blotters',
      value: stats.receivedBlotters ?? 0,
      route: 'ReceivedBlotter',
      params: { initialStatus: 'All' },
      theme: { background: '#ecfeff', border: '#a5f3fc', accent: '#0891b2' },
    },
  ] : [];

  const getProfileImage = () => {
    const profilePictureUrl = resolveApiAssetUrl(user?.profilePicture);
    return profilePictureUrl ? { uri: profilePictureUrl } : null;
  };

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View>
            <Image
              source={require('../assets/BarangayConnect Logo.png')}
              style={styles.appLogo}
              resizeMode="contain"
            />
            <Text style={styles.subtitle}>Welcome back, {user?.firstName}!</Text>
            <View style={styles.miniProfileWrap}>
              {getProfileImage() ? (
                <Image source={getProfileImage()} style={styles.miniProfileImage} />
              ) : (
                <View style={styles.miniProfilePlaceholder}>
                  <Text style={styles.miniProfileInitials}>
                    {user?.firstName?.[0] || ''}{user?.lastName?.[0] || ''}
                  </Text>
                </View>
              )}
            </View>
          </View>
          <TouchableOpacity onPress={handleNotifications} style={styles.notificationButton} activeOpacity={0.8}>
            <Text style={styles.notificationIcon}>🔔</Text>
            {!!stats?.unreadNotifications && (
              <View style={styles.notificationBadge}>
                <Text style={styles.notificationBadgeText}>
                  {stats.unreadNotifications > 99 ? '99+' : stats.unreadNotifications}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
        
        {stats && (
          <View style={styles.statsContainer}>
            {statCards.map((item) => (
              <DashboardStat
                key={item.title}
                title={item.title}
                value={item.value}
                onPress={() => openStatSection(item.route, item.params)}
                theme={item.theme}
              />
            ))}
          </View>
        )}
      </View>

      {!isVerified && (
        <View style={[styles.accountStatusNotice, isApplicationRejected && styles.accountRejectedNotice]}>
          <Text style={[styles.accountStatusTitle, isApplicationRejected && styles.accountRejectedTitle]}>
            {isApplicationRejected ? 'Your account application was denied' : 'Your account is awaiting verification'}
          </Text>
          <Text style={[styles.accountStatusMessage, isApplicationRejected && styles.accountRejectedMessage]}>
            {isApplicationRejected
              ? (user?.verificationNotes || 'Please update your details and ID, then resubmit your application.')
              : 'You can access your profile while the Barangay Secretary reviews your registration. Blotter submission will be available after approval.'}
          </Text>
          {isApplicationRejected && (
            <TouchableOpacity
              style={styles.resubmitButton}
              onPress={() => navigation.navigate('Register', {
                resubmission: true,
                initialData: user,
                verificationNotes: user.verificationNotes,
              })}
            >
              <Text style={styles.resubmitButtonText}>Update and Resubmit</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <View style={styles.dashboardContainer}>
        <Text style={styles.sectionTitle}>Menu</Text>
        
        <View style={styles.tilesWrapper}>
          <View style={styles.tileColumn}>
            <DashboardTile
              title="Submit Blotter"
              description={isVerified ? 'Report issues or concerns' : 'Available after admin verifies your account'}
              icon="📝"
              color={isVerified ? '#007AFF' : '#9ca3af'}
              disabled={!isVerified}
              onPress={() => navigation.navigate('Blotter')}
            />
            
            <DashboardTile
              title="Track Status"
              description="Check progress of submissions"
              icon="📊"
              color="#34C759"
              onPress={() => navigation.navigate('Status')}
            />
          </View>

          <View style={styles.tileColumn}>
            <DashboardTile
              title="My Received Blotters"
              description="View summaries filed against you"
              icon="📨"
              color="#5856D6"
              onPress={() => navigation.navigate('ReceivedBlotter')}
            />
            
            <DashboardTile
              title="My Profile"
              description="Manage your account"
              icon="👤"
              color="#FF9500"
              onPress={() => navigation.navigate('Profile')}
            />
          </View>
        </View>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Serving your community, one issue at a time</Text>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  header: {
    padding: 20,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 14 : 20,
    paddingBottom: 10,
  },
  accountStatusNotice: {
    marginHorizontal: 20,
    marginBottom: 16,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fcd34d',
    backgroundColor: '#fffbeb',
  },
  accountRejectedNotice: {
    borderColor: '#fca5a5',
    backgroundColor: '#fef2f2',
  },
  accountStatusTitle: {
    color: '#92400e',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 5,
  },
  accountRejectedTitle: {
    color: '#991b1b',
  },
  accountStatusMessage: {
    color: '#78350f',
    fontSize: 13,
    lineHeight: 19,
  },
  accountRejectedMessage: {
    color: '#7f1d1d',
  },
  resubmitButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#b91c1c',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 12,
  },
  resubmitButtonText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 20,
  },
  appLogo: {
    width: 170,
    height: 58,
    marginBottom: 6,
    marginLeft: -26,
  },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    marginBottom: 8,
    color: '#1a1a1a',
  },
  subtitle: {
    fontSize: 16,
    opacity: 0.7,
    color: '#666',
  },
  miniProfileWrap: {
    marginTop: 10,
  },
  miniProfileImage: {
    width: 50,
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#d6e4ff',
  },
  miniProfilePlaceholder: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: '#e8f0ff',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#d6e4ff',
  },
  miniProfileInitials: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1f5fd3',
  },
  notificationButton: {
    position: 'relative',
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  notificationIcon: {
    fontSize: 18,
  },
  notificationBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#ef4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  notificationBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 10,
  },
  statsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    backgroundColor: '#f8f9fa',
    borderRadius: 16,
    padding: 14,
  },
  statItem: {
    width: '31%',
    alignItems: 'center',
    marginBottom: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    minHeight: 92,
    justifyContent: 'center',
  },
  statAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 5,
  },
  statNumber: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 6,
  },
  statLabel: {
    fontSize: 10,
    lineHeight: 13,
    color: '#51606f',
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  dashboardContainer: {
    paddingHorizontal: 20,
    marginBottom: 30,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 16,
    color: '#1a1a1a',
  },
  tilesWrapper: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tileColumn: {
    flex: 1,
    marginHorizontal: 6,
  },
  tile: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 4,
  },
  tileDisabled: {
    opacity: 0.8,
  },
  tileIcon: {
    fontSize: 28,
    marginBottom: 10,
  },
  tileTitle: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 6,
    color: '#fff',
    lineHeight: 20,
  },
  tileDescription: {
    fontSize: 12,
    lineHeight: 16,
    color: '#fff',
    opacity: 0.85,
  },
  footer: {
    paddingHorizontal: 20,
    paddingBottom: 40,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 14,
    opacity: 0.6,
    textAlign: 'center',
    color: '#666',
  },
});

export default HomeScreen;
