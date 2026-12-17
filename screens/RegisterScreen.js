import { useState } from 'react';
import {
    Alert,
    FlatList,
    Image,
    KeyboardAvoidingView,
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
import { authAPI, resolveApiAssetUrl, uploadAPI } from '../services/api';

const RegisterScreen = ({ navigation, route }) => {
  const routeParams = route?.params || {};
  const isResubmission = routeParams.resubmission === true;
  const initialDateOfBirth = routeParams.initialData?.dateOfBirth;
  const dateOfBirthValue = initialDateOfBirth
    ? String(initialDateOfBirth).slice(0, 10)
    : '';
  const [formData, setFormData] = useState(() => ({
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: dateOfBirthValue,
    occupation: '',
    email: '',
    password: '',
    confirmPassword: '',
    phoneNumber: '',
    address: {
      barangay: '',
      purok: '',
      street: '',
      city: '',
      province: '',
    },
    profilePicture: '',
    idDocumentUrl: '',
    ...routeParams.initialData,
    dateOfBirth: dateOfBirthValue,
    address: {
      barangay: '',
      purok: '',
      street: '',
      city: '',
      province: '',
      ...routeParams.initialData?.address,
    },
    password: routeParams.currentPassword || '',
    confirmPassword: routeParams.currentPassword || '',
  }));

  const [uploadingProfile, setUploadingProfile] = useState(false);
  const [uploadingId, setUploadingId] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [yearPickerVisible, setYearPickerVisible] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const initialDate = dateOfBirthValue ? new Date(`${dateOfBirthValue}T00:00:00`) : new Date();
    const date = Number.isNaN(initialDate.getTime()) ? new Date() : initialDate;
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });

  const handleInputChange = (field, value) => {
    if (field.includes('address.')) {
      const addressField = field.split('.')[1];
      setFormData((prev) => ({
        ...prev,
        address: {
          ...prev.address,
          [addressField]: value,
        },
      }));
    } else {
      setFormData((prev) => ({
        ...prev,
        [field]: value,
      }));
    }
  };

  const formatDateValue = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayValue = formatDateValue(today);
  const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const calendarDays = (() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    return [
      ...Array(firstWeekday).fill(null),
      ...Array.from({ length: daysInMonth }, (_, index) => new Date(year, month, index + 1))
    ];
  })();
  const years = Array.from(
    { length: Math.max(1, today.getFullYear() - 1899) },
    (_, index) => today.getFullYear() - index
  );
  const { refreshProfile, user } = useAuth();

  const openDatePicker = () => {
    const selectedDate = formData.dateOfBirth
      ? new Date(`${formData.dateOfBirth}T00:00:00`)
      : today;
    const date = Number.isNaN(selectedDate.getTime()) ? today : selectedDate;
    setVisibleMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setYearPickerVisible(false);
    setDatePickerVisible(true);
  };

  const selectDateOfBirth = (date) => {
    const dateValue = formatDateValue(date);
    if (dateValue > todayValue) return;
    handleInputChange('dateOfBirth', dateValue);
    setDatePickerVisible(false);
  };

  const handlePickImage = (field, uploadImage, setUploading, label) => {
    launchImageLibrary(
      {
        mediaType: 'photo',
        quality: 0.8,
        selectionLimit: 1,
      },
      async (response) => {
        if (response.didCancel) return;
        if (response.errorCode || response.errorMessage) {
          Alert.alert('Image selection failed', response.errorMessage || `Unable to select ${label.toLowerCase()}.`);
          return;
        }

        const asset = response.assets?.[0];
        if (!asset?.uri) {
          Alert.alert('Image selection failed', `Unable to select ${label.toLowerCase()}.`);
          return;
        }

        try {
          setUploading(true);
          const uploadForm = new FormData();
          uploadForm.append('image', {
            uri: asset.uri,
            type: asset.type || 'image/jpeg',
            name: asset.fileName || `${field}_${Date.now()}.jpg`,
          });

          const uploadResult = await uploadImage(uploadForm);
          const imageUrl = uploadResult?.data?.profilePicture
            || uploadResult?.data?.idDocumentUrl
            || uploadResult?.data?.image?.url;

          if (!imageUrl) {
            throw new Error(`No ${label.toLowerCase()} URL was returned.`);
          }

          handleInputChange(field, imageUrl);
        } catch (error) {
          Alert.alert(`${label} upload failed`, error?.message || `Failed to upload ${label.toLowerCase()}.`);
        } finally {
          setUploading(false);
        }
      }
    );
  };

  const handlePickProfilePicture = () => {
    handlePickImage('profilePicture', uploadAPI.uploadPublicProfilePicture, setUploadingProfile, 'Profile picture');
  };

  const handlePickIdDocument = () => {
    handlePickImage('idDocumentUrl', uploadAPI.uploadPublicId, setUploadingId, 'ID photo');
  };

  const validateForm = () => {
    if (
      !formData.firstName ||
      !formData.lastName ||
      !formData.email ||
      !formData.phoneNumber ||
      !formData.address.barangay ||
      !formData.address.purok ||
      !formData.address.city ||
      !formData.address.province
    ) {
      Alert.alert('Error', 'Please fill in all required fields');
      return false;
    }

    if (!isResubmission && (!formData.password || !formData.confirmPassword)) {
      Alert.alert('Error', 'Please enter and confirm your password.');
      return false;
    }

    if (!formData.idDocumentUrl) {
      Alert.alert('Error', 'Please upload a photo of your valid ID to submit your application.');
      return false;
    }

    const dateOfBirth = (formData.dateOfBirth || '').trim();
    if (!dateOfBirth) {
      Alert.alert('Error', 'Date of birth is required.');
      return false;
    }

    const parsedDate = new Date(`${dateOfBirth}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)
      || Number.isNaN(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== dateOfBirth
    ) {
      Alert.alert('Error', 'Please select a valid date of birth.');
      return false;
    }

    if (dateOfBirth > formatDateValue(new Date())) {
      Alert.alert('Error', 'Date of birth cannot be in the future.');
      return false;
    }

    if (!isResubmission && formData.password !== formData.confirmPassword) {
      Alert.alert('Error', 'Passwords do not match');
      return false;
    }

    if (!isResubmission && formData.password.length < 6) {
      Alert.alert('Error', 'Password must be at least 6 characters');
      return false;
    }

    return true;
  };

  const handleSubmitRegistration = async () => {
    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);
    try {
      const registrationData = { ...formData };
      registrationData.dateOfBirth = (formData.dateOfBirth || '').trim() || null;
      registrationData.occupation = (formData.occupation || '').trim();
      const rawPhone = (formData.phoneNumber || '').trim();
      if (rawPhone) {
        if (rawPhone.startsWith('0')) {
          registrationData.phoneNumber = '+63' + rawPhone.slice(1);
        } else if (!rawPhone.startsWith('+')) {
          registrationData.phoneNumber = '+63' + rawPhone;
        }
      }
      const result = isResubmission
        ? await authAPI.resubmitRegistration({
            ...registrationData,
            identifier: routeParams.identifier,
            currentPassword: routeParams.currentPassword,
          })
        : await authAPI.register(registrationData);
      if (!result.success) {
        Alert.alert(isResubmission ? 'Resubmission Failed' : 'Registration Failed', result.message || 'Unable to submit your application.');
        return;
      }

      if (isResubmission) {
        Alert.alert(
          'Application resubmitted',
          'Your updated registration and ID have been sent to the Barangay Secretary for review.',
          [{
            text: user ? 'Go to Home' : 'OK',
            onPress: async () => {
              if (user) {
                const profileResult = await refreshProfile();
                if (!profileResult.success || !profileResult.user) {
                  Alert.alert('Unable to refresh your account', profileResult.message || 'Your application was resubmitted.');
                  return;
                }
                navigation.goHome();
              } else {
                navigation.goBack();
              }
            }
          }]
        );
      } else {
        setSubmitted(true);
      }
    } catch (error) {
      Alert.alert(isResubmission ? 'Resubmission Failed' : 'Registration Failed', error?.message || 'Unable to submit your application.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoHome = async () => {
    const result = await refreshProfile();
    if (!result.success || !result.user) {
      Alert.alert('Unable to open your account', result.message || 'Your registration was submitted. Please sign in to continue.');
      return;
    }

    navigation.goHome();
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {submitted ? (
        <ScrollView contentContainerStyle={styles.successContainer}>
          <View style={styles.successCard}>
            <Image
              source={require('../assets/BarangayConnect Logo.png')}
              style={styles.logoImage}
              resizeMode="contain"
            />
            <Text style={styles.successTitle}>Registration Submitted</Text>
            <Text style={styles.successMessage}>
              Your account registration has been submitted and will be validated and approved by the Barangay Secretary. Please allow us 1–2 working days to process your registration. In the meantime, you can access your account profile, but submitting a blotter is still restricted until your account is validated.
              {'\n\n'}
              Once your account is validated, we will ask you to set up an authenticator app to link your account to your device for added security.
            </Text>
            <TouchableOpacity style={styles.button} onPress={handleGoHome}>
              <Text style={styles.buttonText}>Go to Home</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      ) : (
      <ScrollView contentContainerStyle={styles.scrollContainer}>
        <View style={styles.header}>
          <Image
            source={require('../assets/BarangayConnect Logo.png')}
            style={styles.logoImage}
            resizeMode="contain"
          />
          <Text style={styles.title}>{isResubmission ? 'Resubmit Application' : 'Create Account'}</Text>
          <Text style={styles.subtitle}>Join BarangayConnect</Text>
        </View>

        <View style={styles.form}>
          {isResubmission && (
            <View style={styles.denialNotice}>
              <Text style={styles.denialTitle}>Your application was denied</Text>
              <Text style={styles.denialMessage}>
                {routeParams.verificationNotes || 'The admin did not provide a reason. Update your details and ID, then resubmit for review.'}
              </Text>
            </View>
          )}

          <View style={styles.profileSectionRow}>
            <TouchableOpacity style={styles.profilePhotoButton} onPress={handlePickProfilePicture} disabled={uploadingProfile || isSubmitting}>
              {formData.profilePicture ? (
                <Image source={{ uri: resolveApiAssetUrl(formData.profilePicture) }} style={styles.profilePhotoPreview} />
              ) : (
                <Text style={styles.profilePhotoInitial}>+</Text>
              )}
            </TouchableOpacity>

            <View style={styles.profileTextWrap}>
              <Text style={styles.profileSectionTitle}>Profile Picture</Text>
              <Text style={styles.profileSectionHint}>
                {uploadingProfile ? 'Uploading...' : 'Tap the photo box to upload'}
              </Text>
            </View>
          </View>

          <View style={styles.profileSectionRow}>
            <TouchableOpacity
              style={styles.idPhotoButton}
              onPress={handlePickIdDocument}
              disabled={uploadingId || isSubmitting}
            >
              {formData.idDocumentUrl ? (
                <Image source={{ uri: resolveApiAssetUrl(formData.idDocumentUrl) }} style={styles.idPhotoPreview} />
              ) : (
                <Text style={styles.profilePhotoInitial}>+</Text>
              )}
            </TouchableOpacity>
            <View style={styles.profileTextWrap}>
              <Text style={styles.profileSectionTitle}>Valid ID Photo *</Text>
              <Text style={styles.profileSectionHint}>
                {uploadingId ? 'Uploading ID...' : 'Required for admin verification. Tap to upload.'}
              </Text>
            </View>
          </View>

          <View style={styles.row}>
            <TextInput
              style={[styles.input, styles.halfInput]}
              placeholder="First Name *"
              placeholderTextColor={styles.input.color}
              value={formData.firstName}
              onChangeText={(value) => handleInputChange('firstName', value)}
              autoCapitalize="words"
            />
            <TextInput
              style={[styles.input, styles.halfInput]}
              placeholder="Last Name *"
              placeholderTextColor={styles.input.color}
              value={formData.lastName}
              onChangeText={(value) => handleInputChange('lastName', value)}
              autoCapitalize="words"
            />
          </View>

          <TextInput
            style={styles.input}
            placeholder="Middle Name (Optional)"
            placeholderTextColor={styles.input.color}
            value={formData.middleName}
            onChangeText={(value) => handleInputChange('middleName', value)}
            autoCapitalize="words"
          />

          <TextInput
            style={styles.input}
            placeholder="Email"
            placeholderTextColor={styles.input.color}
            value={formData.email}
            onChangeText={(value) => handleInputChange('email', value)}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <TextInput
            style={styles.input}
            placeholder="Phone Number *"
            placeholderTextColor={styles.input.color}
            value={formData.phoneNumber}
            onChangeText={(value) => handleInputChange('phoneNumber', value)}
            keyboardType="phone-pad"
          />

          <TouchableOpacity
            style={[styles.input, styles.dateInput]}
            onPress={openDatePicker}
            accessibilityRole="button"
            accessibilityLabel="Select date of birth"
            accessibilityHint="Opens a calendar. Future dates cannot be selected."
          >
            <Text style={formData.dateOfBirth ? styles.dateInputText : styles.dateInputPlaceholder}>
              {formData.dateOfBirth || 'Date of Birth *'}
            </Text>
            <Text style={styles.dateInputIcon}>📅</Text>
          </TouchableOpacity>

          <TextInput
            style={styles.input}
            placeholder="Occupation (Optional)"
            placeholderTextColor={styles.input.color}
            value={formData.occupation || ''}
            onChangeText={(value) => handleInputChange('occupation', value)}
            maxLength={100}
            autoCapitalize="words"
          />

          <TextInput
            style={styles.input}
            placeholder="Barangay *"
            placeholderTextColor={styles.input.color}
            value={formData.address.barangay}
            onChangeText={(value) => handleInputChange('address.barangay', value)}
            autoCapitalize="words"
          />

          <TextInput
            style={styles.input}
            placeholder="Purok *"
            placeholderTextColor={styles.input.color}
            value={formData.address.purok}
            onChangeText={(value) => handleInputChange('address.purok', value)}
            autoCapitalize="words"
          />

          <TextInput
            style={styles.input}
            placeholder="Street Address (Optional)"
            placeholderTextColor={styles.input.color}
            value={formData.address.street}
            onChangeText={(value) => handleInputChange('address.street', value)}
            autoCapitalize="words"
          />

          <TextInput
            style={styles.input}
            placeholder="City *"
            placeholderTextColor={styles.input.color}
            value={formData.address.city}
            onChangeText={(value) => handleInputChange('address.city', value)}
            autoCapitalize="words"
          />

          <TextInput
            style={styles.input}
            placeholder="Province *"
            placeholderTextColor={styles.input.color}
            value={formData.address.province}
            onChangeText={(value) => handleInputChange('address.province', value)}
            autoCapitalize="words"
          />

          {!isResubmission && (
            <>
              <TextInput
                style={styles.input}
                placeholder="Password *"
                placeholderTextColor={styles.input.color}
                value={formData.password}
                onChangeText={(value) => handleInputChange('password', value)}
                secureTextEntry
                autoCapitalize="none"
              />

              <TextInput
                style={styles.input}
                placeholder="Confirm Password *"
                placeholderTextColor={styles.input.color}
                value={formData.confirmPassword}
                onChangeText={(value) => handleInputChange('confirmPassword', value)}
                secureTextEntry
                autoCapitalize="none"
              />
            </>
          )}

          <Text style={styles.reviewHint}>
            After submission, an admin will review your registration and ID. Authenticator setup will be required after your account is approved.
          </Text>
          <TouchableOpacity
            style={[styles.button, (isSubmitting || uploadingProfile || uploadingId) && styles.buttonDisabled]}
            onPress={handleSubmitRegistration}
            disabled={isSubmitting || uploadingProfile || uploadingId}
          >
            <Text style={styles.buttonText}>
              {isSubmitting
                ? (isResubmission ? 'Resubmitting Application...' : 'Submitting Application...')
                : (isResubmission ? 'Resubmit Application' : 'Submit Application')}
            </Text>
          </TouchableOpacity>

          {!isResubmission && (
            <TouchableOpacity
              style={styles.linkButton}
              onPress={() => navigation.navigate('Login')}
            >
              <Text style={styles.linkText}>Already have an account? Sign In</Text>
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
      )}
      <Modal
        visible={datePickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDatePickerVisible(false)}
      >
        <View style={styles.datePickerBackdrop}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setDatePickerVisible(false)}
            accessibilityLabel="Close date picker"
          />
          <View style={styles.datePickerCard}>
            <View style={styles.datePickerHandle} />
            <Text style={styles.datePickerTitle}>Select Date of Birth</Text>
            <Text style={styles.datePickerSubtitle}>Choose your birth date. Future dates are unavailable.</Text>
            {yearPickerVisible ? (
              <FlatList
                style={styles.yearList}
                data={years}
                keyExtractor={(year) => String(year)}
                initialScrollIndex={Math.max(0, years.indexOf(visibleMonth.getFullYear()))}
                getItemLayout={(_, index) => ({ length: 44, offset: 44 * index, index })}
                renderItem={({ item: year }) => {
                  const isSelected = year === visibleMonth.getFullYear();
                  return (
                    <TouchableOpacity
                      style={[styles.yearOption, isSelected && styles.yearOptionSelected]}
                      onPress={() => {
                        setVisibleMonth((month) => new Date(year, month.getMonth(), 1));
                        setYearPickerVisible(false);
                      }}
                    >
                      <Text style={[styles.yearOptionText, isSelected && styles.yearOptionTextSelected]}>
                        {year}
                      </Text>
                    </TouchableOpacity>
                  );
                }}
              />
            ) : (
              <>
                <View style={styles.calendarHeader}>
                  <TouchableOpacity
                    style={styles.calendarNavButton}
                    onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                    accessibilityLabel="Previous month"
                  >
                    <Text style={styles.calendarNavText}>‹</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setYearPickerVisible(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Choose year"
                  >
                    <Text style={styles.calendarMonthText}>
                      {visibleMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}⌄
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.calendarNavButton,
                      visibleMonth >= currentMonth && styles.calendarNavButtonDisabled,
                    ]}
                    disabled={visibleMonth >= currentMonth}
                    onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}
                    accessibilityLabel="Next month"
                  >
                    <Text style={styles.calendarNavText}>›</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.calendarGrid}>
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                    <View key={day} style={styles.calendarCell}>
                      <Text style={styles.calendarWeekday}>{day}</Text>
                    </View>
                  ))}
                  {calendarDays.map((date, index) => {
                    const dateValue = date ? formatDateValue(date) : '';
                    const isSelected = dateValue && dateValue === formData.dateOfBirth;
                    const isFutureDate = dateValue > todayValue;
                    return (
                      <TouchableOpacity
                        key={`${visibleMonth.getFullYear()}-${visibleMonth.getMonth()}-${index}`}
                        disabled={!date || isFutureDate}
                        style={[
                          styles.calendarCell,
                          isSelected && styles.calendarSelectedCell,
                          isFutureDate && styles.calendarFutureCell,
                        ]}
                        onPress={() => selectDateOfBirth(date)}
                      >
                        <Text
                          style={[
                            styles.calendarDayText,
                            isSelected && styles.calendarSelectedDayText,
                            isFutureDate && styles.calendarFutureDayText,
                          ]}
                        >
                          {date ? date.getDate() : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
            <TouchableOpacity
              style={styles.calendarCancelButton}
              onPress={() => {
                setYearPickerVisible(false);
                setDatePickerVisible(false);
              }}
            >
              <Text style={styles.calendarCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 24,
    paddingHorizontal: 20,
  },
  successContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
  },
  successCard: {
    backgroundColor: '#f8fafc',
    borderColor: '#dbe4f0',
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
  },
  successTitle: {
    color: '#0f172a',
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 16,
  },
  successMessage: {
    color: '#334155',
    fontSize: 15,
    lineHeight: 23,
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 0) + 14 : 20,
  },
  logoImage: {
    width: 180,
    height: 70,
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#007AFF',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: '#666',
  },
  form: {
    width: '100%',
  },
  profileSectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  denialNotice: {
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
  },
  denialTitle: {
    color: '#9a3412',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  denialMessage: {
    color: '#7c2d12',
    fontSize: 14,
    lineHeight: 20,
  },
  profilePhotoButton: {
    width: 76,
    height: 76,
    borderRadius: 14,
    backgroundColor: '#f1f5ff',
    borderWidth: 1,
    borderColor: '#b7ccff',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  profilePhotoPreview: {
    width: '100%',
    height: '100%',
  },
  profilePhotoInitial: {
    fontSize: 30,
    color: '#007AFF',
    lineHeight: 34,
  },
  idPhotoButton: {
    width: 108,
    height: 76,
    borderRadius: 10,
    backgroundColor: '#f1f5ff',
    borderWidth: 1,
    borderColor: '#b7ccff',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  idPhotoPreview: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  profileTextWrap: {
    marginLeft: 12,
    flex: 1,
  },
  profileSectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f2937',
  },
  profileSectionHint: {
    marginTop: 4,
    fontSize: 13,
    color: '#64748b',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  input: {
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 8,
    padding: 16,
    fontSize: 16,
    marginBottom: 12,
    backgroundColor: '#f8f9fa',
    color: '#111827',
  },
  dateInput: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateInputText: {
    color: '#111827',
    fontSize: 16,
  },
  dateInputPlaceholder: {
    color: '#9ca3af',
    fontSize: 16,
  },
  dateInputIcon: {
    fontSize: 18,
  },
  datePickerBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
  },
  datePickerCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 28,
  },
  datePickerHandle: {
    width: 44,
    height: 5,
    borderRadius: 999,
    alignSelf: 'center',
    backgroundColor: '#d9dee8',
    marginBottom: 16,
  },
  datePickerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#102033',
  },
  datePickerSubtitle: {
    color: '#64748b',
    fontSize: 13,
    marginTop: 4,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
    marginBottom: 8,
  },
  calendarNavButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  calendarNavButtonDisabled: {
    opacity: 0.4,
  },
  calendarNavText: {
    fontSize: 28,
    lineHeight: 32,
    color: '#1554a6',
  },
  calendarMonthText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#102033',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarCell: {
    width: '14.2857%',
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarWeekday: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '600',
  },
  calendarDayText: {
    color: '#162133',
    fontSize: 15,
  },
  calendarSelectedCell: {
    backgroundColor: '#2457d6',
    borderRadius: 21,
  },
  calendarSelectedDayText: {
    color: '#fff',
    fontWeight: '700',
  },
  calendarFutureCell: {
    opacity: 0.4,
  },
  calendarFutureDayText: {
    color: '#94a3b8',
  },
  yearList: {
    maxHeight: 300,
    marginTop: 12,
  },
  yearOption: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  yearOptionSelected: {
    backgroundColor: '#2457d6',
  },
  yearOptionText: {
    color: '#162133',
    fontSize: 16,
  },
  yearOptionTextSelected: {
    color: '#fff',
    fontWeight: '700',
  },
  calendarCancelButton: {
    alignSelf: 'flex-end',
    backgroundColor: '#eef2f7',
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginTop: 14,
  },
  calendarCancelText: {
    color: '#162133',
    fontWeight: '600',
  },
  halfInput: {
    width: '48%',
  },
  button: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginBottom: 16,
    marginTop: 8,
  },
  buttonDisabled: {
    backgroundColor: '#ccc',
  },
  buttonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  reviewHint: {
    color: '#64748b',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
    marginBottom: 8,
  },
  linkButton: {
    alignItems: 'center',
  },
  linkText: {
    color: '#007AFF',
    fontSize: 14,
  },
});

export default RegisterScreen;