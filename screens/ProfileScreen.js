import { useEffect, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    Image,
    Modal,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { useAuth } from '../context/AuthContext';
import { uploadAPI, userAPI } from '../services/api';

const emptyEditValues = (user) => ({
  firstName: user?.firstName || '',
  middleName: user?.middleName || '',
  lastName: user?.lastName || '',
  dateOfBirth: user?.dateOfBirth ? new Date(user.dateOfBirth).toISOString().slice(0, 10) : '',
  occupation: user?.occupation || '',
  idDocumentUrl: user?.idDocumentUrl || '',
  email: user?.email || '',
  phoneNumber: user?.phoneNumber || '',
  street: user?.address?.street || '',
  purok: user?.address?.purok || '',
  barangay: user?.address?.barangay || '',
  city: user?.address?.city || '',
  province: user?.address?.province || '',
  zipCode: user?.address?.zipCode || '',
});

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || (Platform.OS === 'android' ? 'http://10.0.2.2:5000/api' : 'http://localhost:5000/api');
const API_ORIGIN = API_BASE_URL.replace(/\/api\/?$/, '');

const resolveImageUri = (uri) => {
  if (!uri) return null;
  if (/^https?:\/\//i.test(uri)) return uri;
  return `${API_ORIGIN}${uri.startsWith('/') ? '' : '/'}${uri}`;
};

const formatDateOfBirth = (value) => {
  if (!value) return 'Not provided';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not provided' : date.toLocaleDateString();
};

const ProfileField = ({ label, value, onChangeText, placeholder, keyboardType = 'default', multiline = false }) => (
  <View style={styles.fieldBlock}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <TextInput
      style={[styles.fieldInput, multiline && styles.fieldInputMultiline]}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor="#9aa4b2"
      keyboardType={keyboardType}
      multiline={multiline}
      textAlignVertical={multiline ? 'top' : 'center'}
    />
  </View>
);

const formatChangeTime = (value) => {
  if (!value) return 'Unknown time';
  const date = new Date(value);
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const ProfileScreen = ({ navigation }) => {
  const { user, logout, refreshProfile, isDarkMode } = useAuth();
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingId, setUploadingId] = useState(false);
  const [editValues, setEditValues] = useState(() => emptyEditValues(user));
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const calendarDays = (() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return [
      ...Array(firstWeekday).fill(null),
      ...Array.from({ length: daysInMonth }, (_, index) => new Date(year, month, index + 1)),
    ];
  })();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  useEffect(() => {
    refreshProfile().then((result) => {
      if (!result.success) {
        console.error('Failed to refresh profile:', result.message);
      }
    });
  }, [refreshProfile]);

  useEffect(() => {
    setEditValues(emptyEditValues(user));
  }, [user]);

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

  const openEditProfile = () => {
    setEditValues(emptyEditValues(user));
    setEditModalVisible(true);
  };

  const openDatePicker = () => {
    const date = editValues.dateOfBirth ? new Date(`${editValues.dateOfBirth}T00:00:00`) : new Date();
    setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setDatePickerVisible(true);
  };

  const selectDateOfBirth = (date) => {
    const formatted = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    setEditValues((previous) => ({ ...previous, dateOfBirth: formatted }));
    setDatePickerVisible(false);
  };

  const handlePickIdDocument = () => {
    launchImageLibrary({ mediaType: 'photo', quality: 0.9, selectionLimit: 1 }, async (pickerResponse) => {
      if (pickerResponse.didCancel) return;
      if (pickerResponse.errorCode || pickerResponse.errorMessage) {
        Alert.alert('ID upload error', pickerResponse.errorMessage || 'Unable to select your ID.');
        return;
      }

      const asset = pickerResponse.assets?.[0];
      if (!asset?.uri) return;

      setUploadingId(true);
      try {
        const uploadForm = new FormData();
        uploadForm.append('image', {
          uri: asset.uri,
          type: asset.type || 'image/jpeg',
          name: asset.fileName || `profile_id_${Date.now()}.jpg`,
        });
        const result = await uploadAPI.uploadPublicId(uploadForm);
        const idDocumentUrl = result?.data?.idDocumentUrl || result?.data?.image?.url;
        if (!idDocumentUrl) throw new Error('No ID image URL was returned');
        setEditValues((previous) => ({ ...previous, idDocumentUrl }));
      } catch (error) {
        Alert.alert('ID upload failed', error?.message || 'Unable to upload your ID.');
      } finally {
        setUploadingId(false);
      }
    });
  };

  const handleSaveProfile = async () => {
    if (!editValues.firstName.trim() || !editValues.lastName.trim() || !editValues.phoneNumber.trim() || !editValues.barangay.trim()) {
      Alert.alert('Missing information', 'First name, last name, phone number, and barangay are required.');
      return;
    }

    setSavingProfile(true);
    try {
      const response = await userAPI.updateProfile({
        firstName: editValues.firstName.trim(),
        middleName: editValues.middleName.trim(),
        lastName: editValues.lastName.trim(),
        dateOfBirth: editValues.dateOfBirth,
        occupation: editValues.occupation.trim(),
        idDocumentUrl: editValues.idDocumentUrl,
        email: editValues.email.trim() || undefined,
        phoneNumber: editValues.phoneNumber.trim(),
        address: {
          street: editValues.street.trim(),
          purok: editValues.purok.trim(),
          barangay: editValues.barangay.trim(),
          city: editValues.city.trim(),
          province: editValues.province.trim(),
          zipCode: editValues.zipCode.trim(),
        },
      });

      if (response.success) {
        await refreshProfile();
        setEditModalVisible(false);
        Alert.alert('Success', 'Profile updated successfully');
      } else {
        Alert.alert('Error', response.message || 'Failed to update profile');
      }
    } catch (error) {
      Alert.alert('Error', error?.message || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleMenuPress = (action) => {
    switch (action) {
      case 'editProfile':
        openEditProfile();
        break;
      case 'about':
        Alert.alert(
          'About',
          'Barangay Connect v1.0.0\n\nYour community service platform for reporting and tracking barangay issues.'
        );
        break;
      default:
        break;
    }
  };

  const getProfileImage = () => {
    if (user?.profilePicture) {
      return { uri: resolveImageUri(user.profilePicture) };
    }
    return null;
  };

  if (!user) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#007AFF" style={{ marginTop: 40 }} />
      </View>
    );
  }

  const colors = isDarkMode
    ? {
        background: '#0f172a',
        text: '#ffffff',
        subtitle: '#94a3b8',
        muted: '#9aa4b2',
        card: '#0b1220',
        border: '#1f2937',
      }
    : {
        background: '#ffffff',
        text: '#1a1a1a',
        subtitle: '#666666',
        muted: '#9aa4b2',
        card: '#ffffff',
        border: '#e7ecf4',
      };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>My Profile</Text>
        <Text style={[styles.subtitle, { color: colors.subtitle }]}>Manage your account</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} activeOpacity={0.8}>
            <Text style={styles.backText}>Back</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.goHome()} style={styles.homeButton} activeOpacity={0.8}>
            <Text style={styles.homeText}>Home</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.profileContainer}>
        <View style={styles.profileHeader}>
          <View style={styles.avatarContainer}>
            {getProfileImage() ? (
              <Image source={getProfileImage()} style={styles.avatar} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>
                  {user?.firstName?.[0]}{user?.lastName?.[0]}
                </Text>
              </View>
            )}
          </View>
          <Text style={[styles.profileName, { color: colors.text }]}> {user?.firstName} {user?.lastName}</Text>
          <Text style={[styles.profileEmail, { color: colors.subtitle }]}>{user?.email}</Text>
          <Text style={[styles.profilePhone, { color: colors.subtitle }]}>{user?.phoneNumber}</Text>
          <Text style={[styles.profileAddress, { color: colors.subtitle }]}> {user?.address?.barangay}, {user?.address?.city || 'City'}</Text>
        </View>

        <View style={[styles.detailsCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.detailsTitle, { color: colors.text }]}>Resident Information</Text>
          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: colors.subtitle }]}>Date of Birth</Text>
            <Text style={[styles.detailValue, { color: colors.text }]}>{formatDateOfBirth(user.dateOfBirth)}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: colors.subtitle }]}>Occupation</Text>
            <Text style={[styles.detailValue, { color: colors.text }]}>{user.occupation || 'Not provided'}</Text>
          </View>
          <Text style={[styles.detailLabel, { color: colors.subtitle, marginTop: 10 }]}>Attached Valid ID</Text>
          {user.idDocumentUrl ? (
            <Image source={{ uri: resolveImageUri(user.idDocumentUrl) }} style={styles.idDocumentImage} resizeMode="contain" />
          ) : (
            <Text style={[styles.detailValue, { color: colors.text }]}>No ID image available</Text>
          )}
        </View>

        <TouchableOpacity style={styles.editButton} onPress={openEditProfile} activeOpacity={0.85}>
          <Text style={styles.editButtonText}>Edit Profile</Text>
        </TouchableOpacity>

        <View style={styles.menuContainer}>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => handleMenuPress('about')}
          >
            <Text style={styles.menuText}>ℹ️ About</Text>
            <Text style={styles.menuArrow}>›</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.logsSection}>
          <Text style={styles.sectionTitle}>Account Changes Logs</Text>
          {(user?.accountChanges || []).length === 0 ? (
            <View style={styles.emptyLogsCard}>
              <Text style={styles.emptyLogsTitle}>No changes logged yet</Text>
              <Text style={styles.emptyLogsText}>
                Updates to your profile will appear here after you save changes.
              </Text>
            </View>
          ) : (
            (user?.accountChanges || []).slice(0, 10).map((log, index) => (
              <View key={`${log.createdAt || index}-${index}`} style={styles.logCard}>
                <View style={styles.logHeader}>
                  <Text style={styles.logTitle}>Profile updated</Text>
                  <Text style={styles.logTime}>{formatChangeTime(log.createdAt)}</Text>
                </View>
                <Text style={styles.logSummary}>
                  {Array.isArray(log.changes) && log.changes.length > 0
                    ? log.changes.map((item) => item.label).join(', ')
                    : 'Account details were changed.'}
                </Text>
                {Array.isArray(log.changes) && log.changes.length > 0 && (
                  <View style={styles.logChangesList}>
                    {log.changes.slice(0, 4).map((item) => (
                      <View key={`${item.field}-${item.label}`} style={styles.logChangeRow}>
                        <Text style={styles.logChangeLabel}>{item.label}</Text>
                        <Text style={styles.logChangeValue}>{item.before} → {item.after}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            ))
          )}
        </View>

        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Text style={styles.logoutButtonText}>Logout</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={editModalVisible} animationType="slide" transparent onRequestClose={() => setEditModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit Profile</Text>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalScrollContent}>
              {user.profilePicture ? (
                <View style={styles.fieldBlock}>
                  <Text style={styles.fieldLabel}>Profile Picture</Text>
                  <Image source={{ uri: resolveImageUri(user.profilePicture) }} style={styles.editProfileImage} resizeMode="cover" />
                </View>
              ) : null}
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Attach Valid ID</Text>
                <TouchableOpacity style={styles.idUploadButton} onPress={handlePickIdDocument} disabled={uploadingId} activeOpacity={0.85}>
                  <Text style={styles.idUploadButtonText}>{uploadingId ? 'Uploading ID...' : editValues.idDocumentUrl ? 'Replace ID' : 'Attach ID'}</Text>
                </TouchableOpacity>
                {editValues.idDocumentUrl ? (
                  <Image source={{ uri: resolveImageUri(editValues.idDocumentUrl) }} style={styles.editIdImage} resizeMode="contain" />
                ) : <Text style={styles.idMissingText}>No ID image attached</Text>}
              </View>
              <ProfileField label="First Name" value={editValues.firstName} onChangeText={(text) => setEditValues((prev) => ({ ...prev, firstName: text }))} placeholder="First name" />
              <ProfileField label="Middle Name" value={editValues.middleName} onChangeText={(text) => setEditValues((prev) => ({ ...prev, middleName: text }))} placeholder="Middle name" />
              <ProfileField label="Last Name" value={editValues.lastName} onChangeText={(text) => setEditValues((prev) => ({ ...prev, lastName: text }))} placeholder="Last name" />
              <View style={styles.fieldBlock}>
                <Text style={styles.fieldLabel}>Date of Birth</Text>
                <TouchableOpacity style={styles.datePickerButton} onPress={openDatePicker} activeOpacity={0.85}>
                  <Text style={[styles.datePickerText, !editValues.dateOfBirth && styles.datePickerPlaceholder]}>
                    {editValues.dateOfBirth || 'Select date of birth'}
                  </Text>
                  <Text style={styles.datePickerIcon}>▦</Text>
                </TouchableOpacity>
              </View>
              <ProfileField label="Occupation" value={editValues.occupation} onChangeText={(text) => setEditValues((prev) => ({ ...prev, occupation: text }))} placeholder="Occupation" />
              <ProfileField label="Email" value={editValues.email} onChangeText={(text) => setEditValues((prev) => ({ ...prev, email: text }))} placeholder="Email address" keyboardType="email-address" />
              <ProfileField label="Phone Number" value={editValues.phoneNumber} onChangeText={(text) => setEditValues((prev) => ({ ...prev, phoneNumber: text }))} placeholder="Phone number" keyboardType="phone-pad" />
              <ProfileField label="Street" value={editValues.street} onChangeText={(text) => setEditValues((prev) => ({ ...prev, street: text }))} placeholder="Street" />
              <ProfileField label="Purok" value={editValues.purok} onChangeText={(text) => setEditValues((prev) => ({ ...prev, purok: text }))} placeholder="Purok" />
              <ProfileField label="Barangay" value={editValues.barangay} onChangeText={(text) => setEditValues((prev) => ({ ...prev, barangay: text }))} placeholder="Barangay" />
              <ProfileField label="City" value={editValues.city} onChangeText={(text) => setEditValues((prev) => ({ ...prev, city: text }))} placeholder="City" />
              <ProfileField label="Province" value={editValues.province} onChangeText={(text) => setEditValues((prev) => ({ ...prev, province: text }))} placeholder="Province" />
              <ProfileField label="Zip Code" value={editValues.zipCode} onChangeText={(text) => setEditValues((prev) => ({ ...prev, zipCode: text }))} placeholder="Zip code" keyboardType="numeric" />

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.cancelButton} onPress={() => setEditModalVisible(false)} activeOpacity={0.8}>
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.saveButton} onPress={handleSaveProfile} activeOpacity={0.85}>
                  {savingProfile ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveButtonText}>Save Changes</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={datePickerVisible} transparent animationType="fade" onRequestClose={() => setDatePickerVisible(false)}>
        <View style={styles.calendarBackdrop}>
          <TouchableOpacity style={styles.calendarBackdropPress} onPress={() => setDatePickerVisible(false)} activeOpacity={1} />
          <View style={styles.calendarCard}>
            <Text style={styles.calendarTitle}>Date of Birth</Text>
            <View style={styles.calendarHeader}>
              <TouchableOpacity style={styles.calendarNavButton} onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
                <Text style={styles.calendarNavText}>‹</Text>
              </TouchableOpacity>
              <Text style={styles.calendarMonthText}>{visibleMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
              <TouchableOpacity
                style={[styles.calendarNavButton, visibleMonth.getFullYear() === today.getFullYear() && visibleMonth.getMonth() >= today.getMonth() && styles.calendarNavDisabled]}
                disabled={visibleMonth.getFullYear() === today.getFullYear() && visibleMonth.getMonth() >= today.getMonth()}
                onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}
              >
                <Text style={styles.calendarNavText}>›</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.calendarGrid}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <View key={day} style={styles.calendarCell}><Text style={styles.calendarWeekday}>{day}</Text></View>
              ))}
              {calendarDays.map((date, index) => {
                if (!date) return <View key={`empty-${index}`} style={styles.calendarCell} />;
                const disabled = date > today;
                const selected = editValues.dateOfBirth === `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
                return (
                  <TouchableOpacity
                    key={`${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`}
                    style={[styles.calendarCell, selected && styles.calendarSelectedCell]}
                    onPress={() => selectDateOfBirth(date)}
                    disabled={disabled}
                  >
                    <Text style={[styles.calendarDayText, disabled && styles.calendarDisabledText, selected && styles.calendarSelectedText]}>{date.getDate()}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.calendarActions}>
              <TouchableOpacity onPress={() => { setEditValues((previous) => ({ ...previous, dateOfBirth: '' })); setDatePickerVisible(false); }}>
                <Text style={styles.calendarClearText}>Clear</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.calendarDoneButton} onPress={() => setDatePickerVisible(false)}>
                <Text style={styles.calendarDoneText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
    paddingBottom: 10,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 14 : 20,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    marginTop: 14,
    zIndex: 20,
    elevation: 20,
  },
  backButton: {
    flex: 1,
    backgroundColor: '#007AFF',
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backText: {
    fontSize: 14,
    color: '#fff',
    fontWeight: '600',
  },
  homeButton: {
    flex: 1,
    backgroundColor: '#34C759',
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  homeText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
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
  profileContainer: {
    paddingHorizontal: 20,
  },
  profileHeader: {
    alignItems: 'center',
    marginBottom: 30,
  },
  avatarContainer: {
    marginBottom: 16,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  avatarPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#f0f0f0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#007AFF',
  },
  profileName: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 4,
    color: '#1a1a1a',
  },
  profileEmail: {
    fontSize: 14,
    opacity: 0.7,
    color: '#666',
    marginBottom: 4,
  },
  profilePhone: {
    fontSize: 14,
    opacity: 0.7,
    color: '#666',
    marginBottom: 4,
  },
  profileAddress: {
    fontSize: 14,
    opacity: 0.7,
    color: '#666',
    textAlign: 'center',
  },
  datePickerButton: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#d8e0ea',
    borderRadius: 8,
    paddingHorizontal: 12,
    backgroundColor: '#f8fafc',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  datePickerText: { color: '#1f2937', fontSize: 15 },
  datePickerPlaceholder: { color: '#9aa4b2' },
  datePickerIcon: { color: '#1554a6', fontSize: 18 },
  editProfileImage: { width: 76, height: 76, borderRadius: 38 },
  idUploadButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#e8f1ff',
    borderWidth: 1,
    borderColor: '#9abcf7',
  },
  idUploadButtonText: { color: '#1554a6', fontWeight: '600' },
  editIdImage: { width: '100%', height: 160, marginTop: 10, borderRadius: 8, backgroundColor: '#f1f5f9' },
  idMissingText: { color: '#667085', fontSize: 13, marginTop: 6 },
  calendarBackdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: 'rgba(15, 23, 42, 0.48)' },
  calendarBackdropPress: { ...StyleSheet.absoluteFillObject },
  calendarCard: { padding: 18, borderRadius: 16, backgroundColor: '#fff' },
  calendarTitle: { fontSize: 18, fontWeight: '700', color: '#102033' },
  calendarHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 8 },
  calendarNavButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#f1f5f9' },
  calendarNavDisabled: { opacity: 0.4 },
  calendarNavText: { color: '#1554a6', fontSize: 26, lineHeight: 30 },
  calendarMonthText: { color: '#102033', fontSize: 16, fontWeight: '700' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: { width: '14.2857%', height: 42, alignItems: 'center', justifyContent: 'center' },
  calendarWeekday: { color: '#64748b', fontSize: 12, fontWeight: '600' },
  calendarDayText: { color: '#162133', fontSize: 15 },
  calendarDisabledText: { color: '#cbd5e1' },
  calendarSelectedCell: { borderRadius: 21, backgroundColor: '#2457d6' },
  calendarSelectedText: { color: '#fff', fontWeight: '700' },
  calendarActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  calendarClearText: { padding: 10, color: '#2457d6', fontWeight: '600' },
  calendarDoneButton: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 8, backgroundColor: '#2457d6' },
  calendarDoneText: { color: '#fff', fontWeight: '600' },
  detailsCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 18,
  },
  detailsTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 7,
    gap: 12,
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  detailValue: {
    flexShrink: 1,
    fontSize: 14,
    textAlign: 'right',
  },
  idDocumentImage: {
    width: '100%',
    height: 190,
    marginTop: 8,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  editButton: {
    backgroundColor: '#1f5fd3',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 18,
    shadowColor: '#1f5fd3',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  editButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  menuContainer: {
    gap: 1,
    marginBottom: 18,
  },
  menuItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e7ecf4',
  },
  menuText: {
    fontSize: 16,
    color: '#1a1a1a',
  },
  menuArrow: {
    fontSize: 20,
    opacity: 0.5,
    color: '#666',
  },
  logsSection: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#15202b',
    marginBottom: 12,
  },
  emptyLogsCard: {
    backgroundColor: '#f8f9fb',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e6ebf2',
  },
  emptyLogsTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1a1a',
    marginBottom: 6,
  },
  emptyLogsText: {
    fontSize: 13,
    color: '#667085',
    lineHeight: 18,
  },
  logCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e6ebf2',
    marginBottom: 12,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 8,
  },
  logTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#15202b',
    flex: 1,
  },
  logTime: {
    fontSize: 12,
    color: '#667085',
    textAlign: 'right',
  },
  logSummary: {
    fontSize: 13,
    color: '#344054',
    marginBottom: 10,
    lineHeight: 18,
  },
  logChangesList: {
    gap: 8,
  },
  logChangeRow: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 10,
  },
  logChangeLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#344054',
    marginBottom: 3,
  },
  logChangeValue: {
    fontSize: 12,
    color: '#475467',
    lineHeight: 16,
  },
  logoutButton: {
    backgroundColor: '#FF3B30',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginBottom: 20,
  },
  logoutButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '92%',
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#15202b',
    marginBottom: 14,
  },
  modalScrollContent: {
    paddingBottom: 18,
  },
  fieldBlock: {
    marginBottom: 12,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#344054',
    marginBottom: 6,
  },
  fieldInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#d7dfeb',
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: '#f9fbfd',
    color: '#15202b',
  },
  fieldInputMultiline: {
    minHeight: 54,
    paddingTop: 12,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  cancelButton: {
    flex: 1,
    backgroundColor: '#eef2f7',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: '#344054',
    fontWeight: '700',
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#1f5fd3',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#fff',
    fontWeight: '700',
  },
});

export default ProfileScreen;
