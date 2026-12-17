import { useRef, useState } from 'react';
import {
    Alert,
    Image,
    KeyboardAvoidingView,
    Modal,
    PanResponder,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import Svg, { Path } from 'react-native-svg';
import { useAuth } from '../context/AuthContext';
import { complaintAPI, uploadAPI } from '../services/api';

const CERTIFICATION_TEXT = 'I hereby certify and acknowledge that all information stated is true, complete, and correct to the best of my personal knowledge and belief. I understand that any false, malicious, or fabricated statement made herein may subject me to appropriate legal action under applicable Philippine laws, and I authorize Barangay VII, Mercedes to record and process these details strictly for official Katarungang Pambarangay / peace and order documentation in accordance with the Data Privacy Act of 2012 (RA 10173).';
const MAX_EVIDENCE_FILES = 5;
const MAX_EVIDENCE_IMAGE_FILE_SIZE = 50 * 1024 * 1024;
const MAX_EVIDENCE_VIDEO_FILE_SIZE = 500 * 1024 * 1024;
const STEP_TITLES = ['Blotter details', 'Evidence', 'Review', 'Confirmation'];

const SignaturePad = ({ onChange }) => {
  const [paths, setPaths] = useState([]);
  const [activePath, setActivePath] = useState('');
  const pathsRef = useRef([]);
  const activePathRef = useRef('');
  const padWidthRef = useRef(1);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const toSvgData = (nextPaths) => {
    const body = nextPaths.map((path) => `<path d="${path}" fill="none" stroke="#172b4d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    return body ? `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 160">${body}</svg>`)}` : '';
  };

  const getPoint = (event) => ({
    x: Math.max(0, Math.min(360, (event.nativeEvent.locationX / padWidthRef.current) * 360)),
    y: Math.max(0, Math.min(160, event.nativeEvent.locationY)),
  });

  const panResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      const { x, y } = getPoint(event);
      activePathRef.current = `M ${x} ${y}`;
      setActivePath(activePathRef.current);
    },
    onPanResponderMove: (event) => {
      const { x, y } = getPoint(event);
      activePathRef.current = `${activePathRef.current} L ${x} ${y}`;
      setActivePath(activePathRef.current);
    },
    onPanResponderRelease: () => {
      if (!activePathRef.current) return;
      const nextPaths = [...pathsRef.current, activePathRef.current];
      pathsRef.current = nextPaths;
      setPaths(nextPaths);
      activePathRef.current = '';
      setActivePath('');
      onChangeRef.current(toSvgData(nextPaths));
    },
    onPanResponderTerminate: () => {
      activePathRef.current = '';
      setActivePath('');
    },
  })).current;

  const clear = () => {
    pathsRef.current = [];
    activePathRef.current = '';
    setPaths([]);
    setActivePath('');
    onChangeRef.current('');
  };

  return (
    <View>
      <View
        style={styles.signaturePad}
        onLayout={(event) => {
          padWidthRef.current = event.nativeEvent.layout.width || 1;
        }}
        {...panResponder.panHandlers}
      >
        <Svg width="100%" height="160" viewBox="0 0 360 160">
          {[...paths, activePath].filter(Boolean).map((path, index) => (
            <Path key={index} d={path} fill="none" stroke="#172b4d" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </Svg>
        {!paths.length && !activePath ? <Text pointerEvents="none" style={styles.signaturePlaceholder}>Sign here</Text> : null}
      </View>
      <TouchableOpacity style={styles.signatureClearButton} onPress={clear}>
        <Text style={styles.signatureClearText}>Clear Signature</Text>
      </TouchableOpacity>
    </View>
  );
};

const BlotterScreen = ({ navigation }) => {
  const { user } = useAuth();
  const isVerified = user?.verificationStatus === 'verified' || user?.isVerified === true;
  const [currentStep, setCurrentStep] = useState(0);
  const scrollViewRef = useRef(null);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    category: '',
    subCategory: '',
    isForKpMediation: null,
    earliestMediationDate: '',
    location: '',
    incidentDate: '',
    respondentName: '',
    respondentRelationship: '',
    respondentAddress: '',
    respondentContactNumber: '',
    respondentEmail: '',
    isDefendantIdentityUnknown: false,
    respondentIdentificationDescription: '',
    isFilingComplaintAgainstSomeone: null,
    certificationAcknowledged: false,
  });
  const [selectedEvidence, setSelectedEvidence] = useState([]);
  const [evidenceIdUrl, setEvidenceIdUrl] = useState('');
  const [uploadingId, setUploadingId] = useState(false);
  const [eSignature, setESignature] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [submittedBlotterId, setSubmittedBlotterId] = useState('');
  const [selectionSheet, setSelectionSheet] = useState({
    visible: false,
    type: null,
  });
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [datePickerTarget, setDatePickerTarget] = useState('incidentDate');
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const categories = {
    'Civil & Financial Disputes (Subject to KP Mediation)': [
      'Collection of Sum of Money / Unpaid Debt',
      'Breach of Contract / Agreement',
      'Land / Boundary Dispute',
      'Ejectment / Landlord-Tenant Dispute',
      'Damage to Property (Unintentional / Civil)'
    ],
    'Minor Criminal Offenses (Subject to KP Mediation — Penalties ≤ 1 Year or Fine ≤ ₱5,000)': [
      'Slight Physical Injuries',
      'Oral Defamation (Slander) / Intriguing Against Honor',
      'Slander by Deed',
      'Grave / Light Threats',
      'Unjust Vexation / Light Coercion',
      'Trespassing (Simple / Qualified without violence)',
      'Malicious Mischief',
      'Theft / Estafa (Minor Value)'
    ],
    'Community, Public Order & Administrative Reports (Usually "For Record Only" or Ordinance Enforcement)': [
      'Noise Disturbance / Public Nuisance',
      'Alarm and Scandal',
      'Stray Animals / Pet-Related Complaints',
      'Road / Sidewalk Obstruction',
      'Curfew Violation',
      'Vehicular / Traffic Accident',
      'Lost and Found / Missing Items or IDs',
      'Natural Calamity / Fire / Hazard Incident'
    ],
    'Special Cases & Major Offenses (Strictly NOT for KP Mediation — Immediate Referral Required)': [
      'VAWC (Violence Against Women and Their Children - RA 9262)',
      'Child Abuse / CICL (Children in Conflict with the Law - RA 7610 / RA 9344)',
      'Serious / Less Serious Physical Injuries',
      'Robbery / Carnapping / Major Theft',
      'Illegal Drugs / Gambling',
      'Missing Person'
    ]
  };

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

  const formatDateValue = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const handleInputChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const selectFilingAgainstSomeone = (value) => {
    setFormData((previous) => ({
      ...previous,
      isFilingComplaintAgainstSomeone: value,
      ...(value ? {} : {
        respondentName: '',
        respondentRelationship: '',
        respondentAddress: '',
        respondentContactNumber: '',
        respondentEmail: '',
        isDefendantIdentityUnknown: false,
        respondentIdentificationDescription: '',
      })
    }));
  };

  const selectUnknownDefendant = (value) => {
    setFormData((previous) => ({
      ...previous,
      isDefendantIdentityUnknown: value,
      isForKpMediation: value ? false : previous.isForKpMediation,
      earliestMediationDate: value ? '' : previous.earliestMediationDate,
      respondentEmail: value ? '' : previous.respondentEmail,
      respondentIdentificationDescription: value ? previous.respondentIdentificationDescription : '',
    }));
  };

  const selectCategory = (category) => {
    setFormData(prev => ({
      ...prev,
      category: prev.category === category ? '' : category,
      subCategory: ''
    }));
  };

  const selectSubCategory = (subCategory) => {
    setFormData(prev => ({ ...prev, subCategory }));
  };

  const openSelectionSheet = (type) => {
    setSelectionSheet({
      visible: true,
      type,
    });
  };

  const closeSelectionSheet = () => {
    setSelectionSheet({
      visible: false,
      type: null,
    });
  };

  const handleSelection = (value) => {
    if (selectionSheet.type === 'category') {
      selectCategory(value);
    } else if (selectionSheet.type === 'subCategory') {
      selectSubCategory(value);
    }

    closeSelectionSheet();
  };

  const clearFormFields = () => {
    setFormData({
      title: '',
      description: '',
      category: '',
      subCategory: '',
      isForKpMediation: null,
      earliestMediationDate: '',
      location: '',
      incidentDate: '',
      respondentName: '',
      respondentRelationship: '',
      respondentAddress: '',
      respondentContactNumber: '',
      respondentEmail: '',
      isDefendantIdentityUnknown: false,
      respondentIdentificationDescription: '',
      isFilingComplaintAgainstSomeone: null,
      certificationAcknowledged: false,
    });
    setSelectedEvidence([]);
    setEvidenceIdUrl('');
    setESignature('');
    setSubmittedBlotterId('');
    setCurrentStep(0);
  };

  const selectEvidenceId = () => {
    launchImageLibrary({ mediaType: 'photo', quality: 0.9, selectionLimit: 1 }, async (response) => {
      if (response.didCancel) return;
      if (response.errorCode || response.errorMessage) {
        Alert.alert('ID upload error', response.errorMessage || 'Unable to select your ID.');
        return;
      }

      const asset = response.assets?.[0];
      if (!asset?.uri) return;

      setUploadingId(true);
      try {
        const uploadForm = new FormData();
        uploadForm.append('image', {
          uri: asset.uri,
          type: asset.type || 'image/jpeg',
          name: asset.fileName || `blotter_id_${Date.now()}.jpg`,
        });
        const result = await uploadAPI.uploadPublicId(uploadForm);
        const uploadedUrl = result?.data?.idDocumentUrl || result?.data?.image?.url;
        if (!uploadedUrl) throw new Error('No ID document URL was returned');
        setEvidenceIdUrl(uploadedUrl);
      } catch (error) {
        Alert.alert('ID upload failed', error?.message || 'Unable to upload your ID. Please try again.');
      } finally {
        setUploadingId(false);
      }
    });
  };

  const selectEvidence = () => {
    const remainingSlots = MAX_EVIDENCE_FILES - selectedEvidence.length;
    if (remainingSlots <= 0) {
      Alert.alert('Evidence limit reached', `You can attach up to ${MAX_EVIDENCE_FILES} photos or videos.`);
      return;
    }

    const handlePickerResponse = (response) => {
      if (response.didCancel) return;
      if (response.errorCode || response.errorMessage) {
        Alert.alert('Evidence error', response.errorMessage || 'Unable to select evidence.');
        return;
      }

      const selectedAssets = (response.assets || []).filter((asset) => asset.uri);
      const oversizedVideos = [];
      const oversizedImages = [];
      const newEvidence = [];

      selectedAssets.forEach((asset) => {
        const type = asset.type || (asset.fileName?.match(/\.(mp4|mov|avi|mkv|webm|m4v)$/i) ? 'video/mp4' : 'image/jpeg');
        const isVideo = type.startsWith('video/');
        const maxFileSize = isVideo ? MAX_EVIDENCE_VIDEO_FILE_SIZE : MAX_EVIDENCE_IMAGE_FILE_SIZE;

        if ((asset.fileSize || 0) > maxFileSize) {
          (isVideo ? oversizedVideos : oversizedImages).push(asset);
          return;
        }

        newEvidence.push({
          uri: asset.uri,
          name: asset.fileName || `evidence_${Date.now()}`,
          type,
          mediaType: isVideo ? 'video' : 'image',
        });
      });

      if (oversizedVideos.length || oversizedImages.length) {
        const warnings = [];
        if (oversizedVideos.length) warnings.push('Videos must be 500 MB or smaller (about 1 minute).');
        if (oversizedImages.length) warnings.push('Photos must be 50 MB or smaller.');
        Alert.alert('File too large', warnings.join('\n'));
      }

      if (newEvidence.length) {
        setSelectedEvidence((current) => [...current, ...newEvidence].slice(0, MAX_EVIDENCE_FILES));
      }
    };

    Alert.alert('Add Evidence', 'Choose how to add photos or videos.', [
      {
        text: 'Take Photo',
        onPress: () => launchCamera({ mediaType: 'photo', quality: 0.8, saveToPhotos: true }, handlePickerResponse),
      },
      {
        text: 'Choose Photos or Videos',
        onPress: () => launchImageLibrary({ mediaType: 'mixed', quality: 0.8, selectionLimit: remainingSlots }, handlePickerResponse),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const removeEvidence = (index) => {
    setSelectedEvidence((previous) => previous.filter((_, itemIndex) => itemIndex !== index));
  };

  const validateDetailsStep = () => {
    if (!formData.title.trim()) {
      Alert.alert('Error', 'Please enter a blotter title');
      return false;
    }
    if (!formData.category) {
      Alert.alert('Error', 'Please select a category');
      return false;
    }
    if (!formData.subCategory) {
      Alert.alert('Error', 'Please select a subcategory');
      return false;
    }
    if (!formData.location.trim()) {
      Alert.alert('Error', 'Please enter the location');
      return false;
    }
    if (formData.isFilingComplaintAgainstSomeone === null) {
      Alert.alert('Error', 'Please choose whether you are filing a complaint against someone.');
      return false;
    }
    if (formData.isFilingComplaintAgainstSomeone) {
      if (formData.isDefendantIdentityUnknown) {
        if (!formData.respondentIdentificationDescription.trim()) {
          Alert.alert('Error', 'Please enter identifying details for the unknown respondent.');
          return false;
        }
      } else if (!formData.respondentName.trim()) {
        Alert.alert('Error', 'Please enter the name of the respondent/defendant');
        return false;
      }
      if (!formData.isDefendantIdentityUnknown && formData.respondentEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.respondentEmail.trim())) {
        Alert.alert('Error', 'Please enter a valid respondent email address.');
        return false;
      }
    }
    if (!formData.description.trim()) {
      Alert.alert('Error', 'Please enter the chronological narrative');
      return false;
    }
    if (formData.isForKpMediation === null) {
      Alert.alert('Error', 'Please choose whether this blotter is for record purposes only or KP mediation / conciliation.');
      return false;
    }
    if (formData.isForKpMediation && !formData.earliestMediationDate) {
      Alert.alert('Error', 'Please select your earliest available date for mediation / conciliation.');
      return false;
    }
    if (formData.isDefendantIdentityUnknown && formData.isForKpMediation) {
      Alert.alert('For Record Purposes / Police Referral', 'An unknown respondent can only be reported for record purposes or police referral, not KP mediation / conciliation.');
      return false;
    }
    return true;
  };

  const validateReviewStep = () => {
    if (uploadingId) {
      Alert.alert('Please wait', 'Your ID is still uploading.');
      return false;
    }
    if (!evidenceIdUrl) {
      Alert.alert('ID required', 'Please upload your ID to support this blotter submission.');
      return false;
    }
    if (!eSignature) {
      Alert.alert('eSignature required', 'Please sign the blotter submission before continuing.');
      return false;
    }
    if (!formData.certificationAcknowledged) {
      Alert.alert('Certification required', 'Please acknowledge the disclaimer before submitting.');
      return false;
    }
    return true;
  };

  const goToStep = (step) => {
    setCurrentStep(step);
    scrollViewRef.current?.scrollTo({ y: 0, animated: false });
  };

  const handleSubmit = async () => {
    if (!isVerified) {
      Alert.alert('Verification pending', 'Your account must be verified by a barangay admin before submitting a blotter.');
      return;
    }
    if (!validateReviewStep()) return;

    setIsLoading(true);
    try {
      let uploadedEvidence = [];
      
      if (selectedEvidence.length > 0) {
        const uploadForm = new FormData();
        selectedEvidence.forEach((evidence, index) => {
          uploadForm.append('attachments', {
            uri: evidence.uri,
            type: evidence.type,
            name: evidence.name || `evidence_${index}`,
          });
        });

        const uploadResponse = await uploadAPI.uploadComplaintEvidence(uploadForm);
        if (!uploadResponse.success || !Array.isArray(uploadResponse.data?.attachments)) {
          throw new Error(uploadResponse.message || 'Evidence upload failed');
        }
        uploadedEvidence = uploadResponse.data.attachments;
      }

      const filingAgainstSomeone = formData.isFilingComplaintAgainstSomeone === true;
      const unknownDefendant = filingAgainstSomeone && formData.isDefendantIdentityUnknown;
      const complaintData = {
        ...formData,
        priority: 'Medium',
        isAnonymous: false,
        evidenceIdUrl,
        eSignature,
        certificationAcknowledged: true,
        isFilingComplaintAgainstSomeone: filingAgainstSomeone,
        respondentName: filingAgainstSomeone
          ? unknownDefendant ? '' : formData.respondentName.trim()
          : '',
        respondentRelationship: filingAgainstSomeone ? formData.respondentRelationship.trim() : '',
        respondentAddress: filingAgainstSomeone ? formData.respondentAddress.trim() : '',
        respondentContactNumber: filingAgainstSomeone ? formData.respondentContactNumber.trim() : '',
        respondentEmail: filingAgainstSomeone && !unknownDefendant ? formData.respondentEmail.trim().toLowerCase() : '',
        isDefendantIdentityUnknown: unknownDefendant,
        respondentIdentificationDescription: unknownDefendant ? formData.respondentIdentificationDescription.trim() : '',
        attachments: uploadedEvidence,
        images: uploadedEvidence.filter((attachment) => attachment.resourceType !== 'video'),
      };

      const response = await complaintAPI.submit(complaintData);
      
      if (response.success) {
        setSubmittedBlotterId(response.data?.blotter?.caseNumber || '');
        goToStep(3);
      } else {
        Alert.alert('Error', response.message || 'Failed to submit blotter');
      }
    } catch (error) {
      console.error('Submit blotter error:', error);
      const errorMessage = error?.message || error?.response?.data?.message || 'An unexpected error occurred';
      Alert.alert('Error', errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView ref={scrollViewRef} contentContainerStyle={styles.scrollContainer}>
        <View style={styles.header}>
          <Text style={styles.title}>Submit Blotter</Text>
          <Text style={styles.subtitle}>Help us improve your community</Text>
          {!isVerified && <Text style={styles.verificationNotice}>Your account is pending admin verification. Blotter submission is unavailable until verified.</Text>}
          <View style={styles.headerActions}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} activeOpacity={0.8}>
              <Text style={styles.backText}>Back</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => navigation.goHome()} style={styles.homeButton} activeOpacity={0.8}>
              <Text style={styles.homeText}>Home</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.formContainer}>
          <View style={styles.stepHeader}>
            <Text style={styles.stepCount}>Step {currentStep + 1} of 4</Text>
            <View style={styles.stepProgressRow}>
              {STEP_TITLES.map((stepTitle, index) => (
                <View key={stepTitle} style={styles.stepProgressItem}>
                  <View style={[
                    styles.stepProgressDot,
                    index <= currentStep && styles.stepProgressDotActive,
                  ]}>
                    <Text style={[
                      styles.stepProgressNumber,
                      index <= currentStep && styles.stepProgressNumberActive,
                    ]}>{index + 1}</Text>
                  </View>
                  <Text style={[
                    styles.stepProgressLabel,
                    index === currentStep && styles.stepProgressLabelActive,
                  ]}>{stepTitle}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.stepTitle}>{STEP_TITLES[currentStep]}</Text>
          </View>

          {currentStep === 0 && (
            <>
              <Text style={styles.label}>Blotter Title *</Text>
              <TextInput
                style={styles.input}
                placeholder="Brief description of the issue"
                value={formData.title}
                onChangeText={(value) => handleInputChange('title', value)}
                maxLength={100}
              />

              <Text style={styles.label}>Category and Sub Category *</Text>
              <TouchableOpacity
                style={styles.selectorCard}
                onPress={() => openSelectionSheet('category')}
                activeOpacity={0.85}
              >
                <View style={styles.selectorCardTextWrap}>
                  <Text style={styles.selectorCardLabel}>Category</Text>
                  <Text style={[styles.selectorCardValue, !formData.category && styles.selectorCardPlaceholder]}>
                    {formData.category || 'Choose a category'}
                  </Text>
                </View>
                <View style={styles.selectorCardIconWrap}><Text style={styles.selectorCardIcon}>⌄</Text></View>
              </TouchableOpacity>

              {formData.category ? (
                <TouchableOpacity
                  style={styles.selectorCard}
                  onPress={() => openSelectionSheet('subCategory')}
                  activeOpacity={0.85}
                >
                  <View style={styles.selectorCardTextWrap}>
                    <Text style={styles.selectorCardLabel}>Sub Category</Text>
                    <Text style={[styles.selectorCardValue, !formData.subCategory && styles.selectorCardPlaceholder]}>
                      {formData.subCategory || 'Choose a subcategory'}
                    </Text>
                  </View>
                  <View style={styles.selectorCardIconWrap}><Text style={styles.selectorCardIcon}>⌄</Text></View>
                </TouchableOpacity>
              ) : null}

              <Text style={styles.label}>Location *</Text>
              <TextInput
                style={styles.input}
                placeholder="Where is this issue located?"
                value={formData.location}
                onChangeText={(value) => handleInputChange('location', value)}
              />

              <Text style={styles.label}>Incident Date (If required)</Text>
              <TouchableOpacity
                style={styles.selectorCard}
                onPress={() => { setDatePickerTarget('incidentDate'); setDatePickerVisible(true); }}
                activeOpacity={0.85}
              >
                <View style={styles.selectorCardTextWrap}>
                  <Text style={styles.selectorCardLabel}>Incident Date</Text>
                  <Text style={[styles.selectorCardValue, !formData.incidentDate && styles.selectorCardPlaceholder]}>
                    {formData.incidentDate || 'Select a date'}
                  </Text>
                </View>
                <View style={styles.selectorCardIconWrap}><Text style={styles.selectorCardIcon}>▦</Text></View>
              </TouchableOpacity>

              <Text style={styles.label}>Are you filing a complaint against someone? *</Text>
              <View style={styles.submitOptions}>
                {[false, true].map((value) => {
                  const selected = formData.isFilingComplaintAgainstSomeone === value;
                  return (
                    <TouchableOpacity
                      key={String(value)}
                      style={[styles.optionButton, selected && styles.optionButtonSelected]}
                      onPress={() => selectFilingAgainstSomeone(value)}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.optionText, selected && styles.optionTextSelected]}>{value ? 'Yes' : 'No'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {formData.isFilingComplaintAgainstSomeone && (
                <View style={styles.respondentSection}>
                  <Text style={styles.label}>
                    {formData.isDefendantIdentityUnknown
                      ? 'Respondent/Defendant identity is unknown'
                      : 'Name of the Respondent/Defendant (Person being complained against) *'}
                  </Text>
                  {!formData.isDefendantIdentityUnknown && (
                    <TextInput
                      style={styles.input}
                      placeholder="Enter full name"
                      value={formData.respondentName}
                      onChangeText={(value) => handleInputChange('respondentName', value)}
                    />
                  )}

                  <TouchableOpacity
                    style={styles.checkboxRow}
                    onPress={() => selectUnknownDefendant(!formData.isDefendantIdentityUnknown)}
                    activeOpacity={0.85}
                  >
                    <View style={[styles.checkbox, formData.isDefendantIdentityUnknown && styles.checkboxChecked]}>
                      {formData.isDefendantIdentityUnknown ? <Text style={styles.checkboxTick}>✓</Text> : null}
                    </View>
                    <Text style={styles.checkboxText}>I do not know the respondent’s name/identity</Text>
                  </TouchableOpacity>

                  {formData.isDefendantIdentityUnknown ? (
                    <>
                      <Text style={styles.label}>Identifying description *</Text>
                      <Text style={styles.unknownIdentityNotice}>
                        If unknown, please record identifying descriptions such as physical appearance, clothing, distinguishing marks/tattoos, or vehicle plate number or any other helpful information captured. This must be filed strictly “For Record Purposes / Police Referral,” not KP mediation.
                      </Text>
                      <TextInput
                        style={styles.textArea}
                        placeholder="Describe the respondent’s appearance or other identifying details..."
                        value={formData.respondentIdentificationDescription}
                        onChangeText={(value) => handleInputChange('respondentIdentificationDescription', value)}
                        multiline
                        maxLength={2000}
                      />
                    </>
                  ) : null}

                  <Text style={styles.label}>Relationship to the Respondent/Defendant</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Neighbor, Relative, Co-worker"
                    value={formData.respondentRelationship}
                    onChangeText={(value) => handleInputChange('respondentRelationship', value)}
                  />

                  <Text style={styles.label}>Address of the Respondent/Defendant</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Enter address if known"
                    value={formData.respondentAddress}
                    onChangeText={(value) => handleInputChange('respondentAddress', value)}
                  />

                  <Text style={styles.label}>Contact number (If known)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Enter contact number if known"
                    value={formData.respondentContactNumber}
                    onChangeText={(value) => handleInputChange('respondentContactNumber', value)}
                    keyboardType="phone-pad"
                    maxLength={40}
                  />

                  {!formData.isDefendantIdentityUnknown && (
                    <>
                      <Text style={styles.label}>Email address of the Respondent (if known)</Text>
                      <TextInput
                        style={styles.input}
                        placeholder="Enter email address if known"
                        value={formData.respondentEmail}
                        onChangeText={(value) => handleInputChange('respondentEmail', value)}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        maxLength={254}
                      />
                    </>
                  )}
                </View>
              )}

              <Text style={styles.label}>Chronological Narrative *</Text>
              <Text style={styles.narrativeHint}>
                Please provide as much information as you can, such as <Text style={styles.narrativeEmphasis}>Who</Text> was involved, <Text style={styles.narrativeEmphasis}>What</Text> happened, <Text style={styles.narrativeEmphasis}>Why</Text>, and <Text style={styles.narrativeEmphasis}>Witnesses (if any)</Text>.
              </Text>
              <TextInput
                style={styles.textArea}
                placeholder="Describe what happened in the order it occurred..."
                value={formData.description}
                onChangeText={(value) => handleInputChange('description', value)}
                multiline
                numberOfLines={4}
                maxLength={9000}
              />
              <Text style={styles.characterCount}>{formData.description.length}/9000</Text>

              <Text style={styles.label}>Are you filing this blotter for record purposes only or for KP Mediation / Conciliation? *</Text>
              <View style={styles.submitOptions}>
                <TouchableOpacity
                  style={[styles.optionButton, formData.isForKpMediation === false && styles.optionButtonSelected]}
                  onPress={() => handleInputChange('isForKpMediation', false)}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.optionText, formData.isForKpMediation === false && styles.optionTextSelected]}>
                    {formData.isDefendantIdentityUnknown ? 'For Record Purposes / Police Referral' : 'For Record Purposes Only'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.optionButton,
                    formData.isForKpMediation === true && styles.optionButtonSelected,
                    formData.isDefendantIdentityUnknown && styles.optionButtonDisabled,
                  ]}
                  onPress={() => handleInputChange('isForKpMediation', true)}
                  disabled={formData.isDefendantIdentityUnknown}
                  activeOpacity={0.85}
                >
                  <Text style={[
                    styles.optionText,
                    formData.isForKpMediation === true && styles.optionTextSelected,
                    formData.isDefendantIdentityUnknown && styles.optionTextDisabled,
                  ]}>KP Mediation / Conciliation</Text>
                </TouchableOpacity>
              </View>

              {formData.isForKpMediation === true ? (
                <>
                  <Text style={styles.label}>When is your earliest available for Mediation/Conciliation? *</Text>
                  <TouchableOpacity
                    style={styles.selectorCard}
                    onPress={() => { setDatePickerTarget('earliestMediationDate'); setDatePickerVisible(true); }}
                    activeOpacity={0.85}
                  >
                    <View style={styles.selectorCardTextWrap}>
                      <Text style={styles.selectorCardLabel}>Earliest Available Date</Text>
                      <Text style={[styles.selectorCardValue, !formData.earliestMediationDate && styles.selectorCardPlaceholder]}>
                        {formData.earliestMediationDate || 'Select a date'}
                      </Text>
                    </View>
                    <View style={styles.selectorCardIconWrap}><Text style={styles.selectorCardIcon}>▦</Text></View>
                  </TouchableOpacity>
                </>
              ) : null}
            </>
          )}

          {currentStep === 1 && (
            <>
              <Text style={styles.evidenceHint}>Attach up to five photos or videos as evidence. Photos must be 50 MB or smaller; videos must be 500 MB or smaller (about 1 minute). This step is optional.</Text>
              <TouchableOpacity style={styles.uploadButton} onPress={selectEvidence}>
                <Text style={styles.uploadButtonText}>Add Photos or Videos</Text>
              </TouchableOpacity>
              {selectedEvidence.map((evidence, index) => (
                <View key={`${evidence.uri}-${index}`} style={styles.selectedImageItem}>
                  <View style={styles.mediaItemTextWrap}>
                    <Text style={styles.mediaItemType}>{evidence.mediaType === 'video' ? 'VIDEO' : 'PHOTO'}</Text>
                    <Text style={styles.selectedImageName} numberOfLines={2}>{evidence.name}</Text>
                  </View>
                  <TouchableOpacity style={styles.removeImageButton} onPress={() => removeEvidence(index)}>
                    <Text style={styles.removeImageText}>×</Text>
                  </TouchableOpacity>
                </View>
              ))}
              {selectedEvidence.length > 0 ? (
                <Text style={styles.evidenceCount}>{selectedEvidence.length} of {MAX_EVIDENCE_FILES} files selected</Text>
              ) : null}
            </>
          )}

          {currentStep === 2 && (
            <>
              <View style={styles.reviewCard}>
                <Text style={styles.reviewSectionTitle}>Blotter details</Text>
                {[
                  ['Blotter Title', formData.title],
                  ['Category', formData.category],
                  ['Sub Category', formData.subCategory],
                  ['Location', formData.location],
                  ['Incident Date', formData.incidentDate || 'Not provided'],
                  ['Filing against someone', formData.isFilingComplaintAgainstSomeone ? 'Yes' : 'No'],
                  ...(formData.isFilingComplaintAgainstSomeone ? [
                    ['Respondent/Defendant', formData.isDefendantIdentityUnknown ? 'Unknown' : formData.respondentName],
                    ['Relationship', formData.respondentRelationship || 'Not provided'],
                    ['Address', formData.respondentAddress || 'Not provided'],
                    ['Contact number', formData.respondentContactNumber || 'Not provided'],
                    ...(!formData.isDefendantIdentityUnknown ? [['Email address', formData.respondentEmail || 'Not provided']] : []),
                    ...(formData.isDefendantIdentityUnknown ? [['Identifying description', formData.respondentIdentificationDescription]] : []),
                  ] : []),
                  ['Chronological Narrative', formData.description],
                  ['Filing purpose', formData.isForKpMediation
                    ? 'KP Mediation / Conciliation'
                    : formData.isDefendantIdentityUnknown ? 'For Record Purposes / Police Referral' : 'For Record Purposes Only'],
                  ...(formData.isForKpMediation ? [['Earliest mediation date', formData.earliestMediationDate]] : []),
                  ['Evidence', selectedEvidence.length ? `${selectedEvidence.length} photo/video file(s)` : 'None attached'],
                ].map(([label, value]) => (
                  <View key={label} style={styles.reviewRow}>
                    <Text style={styles.reviewLabel}>{label}</Text>
                    <Text style={styles.reviewValue}>{value}</Text>
                  </View>
                ))}
              </View>

              <Text style={styles.label}>Upload ID for verification *</Text>
              <Text style={styles.evidenceHint}>Attach a clear photo of your valid ID to support this official blotter.</Text>
              <TouchableOpacity style={styles.uploadButton} onPress={selectEvidenceId} disabled={uploadingId}>
                <Text style={styles.uploadButtonText}>{uploadingId ? 'Uploading ID...' : evidenceIdUrl ? 'Replace ID' : 'Upload ID'}</Text>
              </TouchableOpacity>
              {evidenceIdUrl ? (
                <View style={styles.idPreviewContainer}>
                  <Image source={{ uri: evidenceIdUrl }} style={styles.idPreview} resizeMode="cover" />
                  <Text style={styles.idAttachedText}>ID attached</Text>
                </View>
              ) : null}

              <Text style={styles.label}>eSignature *</Text>
              <Text style={styles.evidenceHint}>Sign below to confirm this submission.</Text>
              <SignaturePad onChange={setESignature} />

              <TouchableOpacity
                style={styles.checkboxRow}
                onPress={() => handleInputChange('certificationAcknowledged', !formData.certificationAcknowledged)}
                activeOpacity={0.85}
              >
                <View style={[styles.checkbox, formData.certificationAcknowledged && styles.checkboxChecked]}>
                  {formData.certificationAcknowledged ? <Text style={styles.checkboxTick}>✓</Text> : null}
                </View>
                <Text style={styles.checkboxText}>{CERTIFICATION_TEXT}</Text>
              </TouchableOpacity>
            </>
          )}

          {currentStep === 3 && (
            <View style={styles.confirmationCard}>
              <View style={styles.successIconWrap}><Text style={styles.successIcon}>✓</Text></View>
              <Text style={styles.successTitle}>Blotter Submitted</Text>
              <Text style={styles.successBody}>Your report has been received and is now in the system.</Text>
              <View style={styles.successIdCard}>
                <Text style={styles.successIdLabel}>Case ID</Text>
                <Text style={styles.successIdValue}>{submittedBlotterId || 'Pending assignment'}</Text>
              </View>
              <Text style={styles.confirmationNote}>
                Please allow Barangay officials 1–2 business days to attend to your blotter. If additional information is needed, we will reach out by visiting you or contacting the phone number provided in your blotter.
              </Text>
              <TouchableOpacity
                style={styles.successPrimaryButton}
                onPress={() => {
                  clearFormFields();
                  navigation.navigate('Status');
                }}
                activeOpacity={0.9}
              >
                <Text style={styles.successPrimaryButtonText}>View Status</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.successSecondaryButton}
                onPress={clearFormFields}
                activeOpacity={0.85}
              >
                <Text style={styles.successSecondaryButtonText}>Submit Another Blotter</Text>
              </TouchableOpacity>
            </View>
          )}

          {currentStep < 3 && (
            <View style={styles.stepActions}>
              {currentStep > 0 ? (
                <TouchableOpacity
                  style={[styles.stepActionButton, styles.stepBackButton]}
                  onPress={() => goToStep(currentStep - 1)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.stepBackButtonText}>Back</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[
                  styles.stepActionButton,
                  styles.stepContinueButton,
                  (!isVerified || isLoading) && styles.buttonDisabled,
                  currentStep === 0 && styles.stepContinueButtonFirst,
                ]}
                disabled={!isVerified || isLoading}
                onPress={() => {
                  if (currentStep === 0) {
                    if (validateDetailsStep()) goToStep(1);
                  } else if (currentStep === 1) {
                    goToStep(2);
                  } else {
                    handleSubmit();
                  }
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.submitButtonText}>
                  {currentStep === 2
                    ? (isLoading ? 'Submitting...' : 'Submit Blotter')
                    : currentStep === 1 ? 'Review' : 'Continue to Evidence'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>

      <Modal
        visible={selectionSheet.visible}
        transparent
        animationType="fade"
        onRequestClose={closeSelectionSheet}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={styles.sheetBackdropTouch} activeOpacity={1} onPress={closeSelectionSheet} />
          <View style={styles.sheetCard}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{selectionSheet.type === 'subCategory' ? 'Select Subcategory' : 'Select Category'}</Text>
            <Text style={styles.sheetSubtitle}>
              {selectionSheet.type === 'subCategory' ? 'Choose the issue that best describes your report.' : 'Choose the category that best fits your blotter.'}
            </Text>

            <ScrollView style={styles.sheetOptionsList} keyboardShouldPersistTaps="handled">
              {(selectionSheet.type === 'subCategory' ? (categories[formData.category] || []) : Object.keys(categories)).map((item) => {
                const isSelected = selectionSheet.type === 'subCategory'
                  ? formData.subCategory === item
                  : formData.category === item;

                return (
                  <TouchableOpacity
                    key={item}
                    style={[styles.sheetOption, isSelected && styles.sheetOptionSelected]}
                    onPress={() => handleSelection(item)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.sheetOptionText, isSelected && styles.sheetOptionTextSelected]}>
                      {item}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TouchableOpacity style={styles.sheetCloseButton} onPress={closeSelectionSheet} activeOpacity={0.85}>
              <Text style={styles.sheetCloseButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={datePickerVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setDatePickerVisible(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={styles.sheetBackdropTouch} activeOpacity={1} onPress={() => setDatePickerVisible(false)} />
          <View style={styles.datePickerCard}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{datePickerTarget === 'incidentDate' ? 'Select Incident Date' : 'Select Earliest Mediation Date'}</Text>
            <View style={styles.calendarHeader}>
              <TouchableOpacity
                style={styles.calendarNavButton}
                onPress={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}
                accessibilityLabel="Previous month"
              >
                <Text style={styles.calendarNavText}>‹</Text>
              </TouchableOpacity>
              <Text style={styles.calendarMonthText}>{visibleMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text>
              <TouchableOpacity
                style={styles.calendarNavButton}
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
                const isSelected = dateValue && dateValue === formData[datePickerTarget];
                return (
                  <TouchableOpacity
                    key={`${visibleMonth.getFullYear()}-${visibleMonth.getMonth()}-${index}`}
                    disabled={!date}
                    style={[styles.calendarCell, isSelected && styles.calendarSelectedCell]}
                    onPress={() => {
                      handleInputChange(datePickerTarget, dateValue);
                      setDatePickerVisible(false);
                    }}
                  >
                    <Text style={[styles.calendarDayText, isSelected && styles.calendarSelectedDayText]}>{date ? date.getDate() : ''}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.calendarActions}>
              <TouchableOpacity onPress={() => { handleInputChange(datePickerTarget, ''); setDatePickerVisible(false); }}>
                <Text style={styles.calendarClearText}>Clear Date</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.calendarCancelButton} onPress={() => setDatePickerVisible(false)}>
                <Text style={styles.calendarCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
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
  verificationNotice: {
    marginTop: 12,
    padding: 12,
    borderRadius: 8,
    backgroundColor: '#fff7ed',
    color: '#9a3412',
    fontSize: 14,
  },
  formContainer: {
    paddingHorizontal: 20,
  },
  stepHeader: {
    marginBottom: 22,
  },
  stepCount: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748b',
    marginBottom: 12,
  },
  stepProgressRow: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  stepProgressItem: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  stepProgressDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e8edf4',
    marginBottom: 5,
  },
  stepProgressDotActive: {
    backgroundColor: '#2457d6',
  },
  stepProgressNumber: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '700',
  },
  stepProgressNumberActive: {
    color: '#fff',
  },
  stepProgressLabel: {
    fontSize: 9,
    textAlign: 'center',
    color: '#64748b',
  },
  stepProgressLabelActive: {
    color: '#2457d6',
    fontWeight: '700',
  },
  stepTitle: {
    fontSize: 22,
    color: '#102033',
    fontWeight: '800',
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
    color: '#1a1a1a',
  },
  input: {
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginBottom: 16,
    backgroundColor: '#f8f9fa',
  },
  textArea: {
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    minHeight: 120,
    marginBottom: 16,
    backgroundColor: '#f8f9fa',
  },
  narrativeHint: {
    color: '#596579',
    fontSize: 14,
    lineHeight: 20,
    marginTop: -2,
    marginBottom: 8,
  },
  narrativeEmphasis: {
    fontWeight: '700',
    color: '#24364b',
  },
  unknownIdentityNotice: {
    color: '#9a3412',
    backgroundColor: '#fff7ed',
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  evidenceHint: {
    color: '#596579',
    fontSize: 14,
    lineHeight: 20,
    marginTop: -2,
    marginBottom: 8,
  },
  characterCount: {
    alignSelf: 'flex-end',
    color: '#64748b',
    fontSize: 12,
    marginTop: -10,
    marginBottom: 16,
  },
  selectorCard: {
    borderWidth: 1,
    borderColor: '#dbe2ea',
    borderRadius: 18,
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    marginBottom: 16,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  selectorCardTextWrap: {
    flex: 1,
    paddingRight: 12,
  },
  selectorCardLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: '#8a94a6',
    marginBottom: 4,
  },
  selectorCardValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#102033',
  },
  selectorCardPlaceholder: {
    color: '#8a8f98',
  },
  selectorCardIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#f3f6fb',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectorCardIcon: {
    fontSize: 18,
    color: '#50607a',
    marginTop: -2,
  },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  sheetBackdropTouch: {
    flex: 1,
  },
  sheetCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -8 },
    elevation: 12,
  },
  datePickerCard: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 10,
  },
  calendarNavButton: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: '#f1f5f9' },
  calendarNavText: { fontSize: 28, lineHeight: 32, color: '#1554a6' },
  calendarMonthText: { fontSize: 17, fontWeight: '700', color: '#102033' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarCell: { width: '14.2857%', height: 44, alignItems: 'center', justifyContent: 'center' },
  calendarWeekday: { color: '#64748b', fontSize: 12, fontWeight: '600' },
  calendarDayText: { color: '#162133', fontSize: 15 },
  calendarSelectedCell: { backgroundColor: '#2457d6', borderRadius: 22 },
  calendarSelectedDayText: { color: '#fff', fontWeight: '700' },
  calendarActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
  calendarClearText: { color: '#2457d6', fontWeight: '600', padding: 10 },
  calendarCancelButton: { backgroundColor: '#eef2f7', borderRadius: 10, paddingHorizontal: 18, paddingVertical: 10 },
  calendarCancelText: { color: '#162133', fontWeight: '600' },
  sheetHandle: {
    width: 44,
    height: 5,
    borderRadius: 999,
    alignSelf: 'center',
    backgroundColor: '#d9dee8',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#102033',
  },
  sheetSubtitle: {
    marginTop: 6,
    marginBottom: 16,
    color: '#6b778c',
    fontSize: 14,
    lineHeight: 20,
  },
  sheetOptionsList: {
    maxHeight: 420,
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: '#f8fafc',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  sheetOptionSelected: {
    backgroundColor: '#eef4ff',
    borderColor: '#c9d8ff',
  },
  sheetOptionText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#162133',
  },
  sheetOptionTextSelected: {
    color: '#2457d6',
  },
  sheetCloseButton: {
    marginTop: 6,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    backgroundColor: '#eef2f7',
  },
  sheetCloseButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#334155',
  },
  successBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  successCard: {
    backgroundColor: '#fff',
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 16,
  },
  successIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#e8f8ef',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  successIcon: {
    fontSize: 34,
    color: '#1f9d55',
    fontWeight: '800',
    marginTop: -2,
  },
  successTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#102033',
    marginBottom: 8,
    textAlign: 'center',
  },
  successBody: {
    fontSize: 15,
    lineHeight: 22,
    color: '#5f6b7a',
    textAlign: 'center',
    marginBottom: 18,
  },
  confirmationCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 24,
  },
  confirmationNote: {
    width: '100%',
    color: '#334155',
    backgroundColor: '#eff6ff',
    borderRadius: 12,
    padding: 14,
    lineHeight: 21,
    fontSize: 14,
    marginBottom: 18,
  },
  successIdCard: {
    width: '100%',
    borderRadius: 20,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 18,
  },
  successIdLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: '#7c8797',
    marginBottom: 6,
  },
  successIdValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#2457d6',
  },
  successPrimaryButton: {
    width: '100%',
    backgroundColor: '#2457d6',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 10,
  },
  successPrimaryButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  successSecondaryButton: {
    width: '100%',
    backgroundColor: '#eef2f7',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  successSecondaryButtonText: {
    color: '#334155',
    fontSize: 15,
    fontWeight: '700',
  },
  uploadButton: {
    borderWidth: 2,
    borderColor: '#007AFF',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginBottom: 16,
    borderStyle: 'dashed',
  },
  uploadButtonText: {
    fontSize: 16,
    color: '#007AFF',
  },
  idPreviewContainer: {
    marginBottom: 18,
    alignItems: 'flex-start',
  },
  idPreview: {
    width: 220,
    height: 140,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  idAttachedText: {
    color: '#15803d',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 6,
  },
  signaturePad: {
    height: 160,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  signaturePlaceholder: {
    position: 'absolute',
    top: 68,
    left: 0,
    right: 0,
    textAlign: 'center',
    color: '#94a3b8',
    fontSize: 15,
  },
  signatureClearButton: {
    alignSelf: 'flex-end',
    paddingVertical: 10,
    paddingHorizontal: 4,
    marginBottom: 12,
  },
  signatureClearText: {
    color: '#2457d6',
    fontWeight: '600',
  },
  selectedImagesContainer: {
    marginBottom: 16,
  },
  selectedImageItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
    padding: 8,
    borderRadius: 6,
    marginBottom: 4,
  },
  selectedImageName: {
    fontSize: 14,
    color: '#1a1a1a',
    flex: 1,
  },
  mediaItemTextWrap: {
    flex: 1,
    paddingRight: 10,
  },
  mediaItemType: {
    color: '#2457d6',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  evidenceCount: {
    color: '#64748b',
    fontSize: 13,
    marginBottom: 16,
  },
  reviewCard: {
    backgroundColor: '#f8fafc',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 22,
  },
  reviewSectionTitle: {
    color: '#102033',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 8,
  },
  reviewRow: {
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    paddingVertical: 10,
  },
  reviewLabel: {
    color: '#64748b',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 4,
  },
  reviewValue: {
    color: '#162133',
    fontSize: 14,
    lineHeight: 20,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginVertical: 12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#94a3b8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxChecked: {
    borderColor: '#2457d6',
    backgroundColor: '#2457d6',
  },
  checkboxTick: {
    color: '#fff',
    fontSize: 15,
    lineHeight: 18,
    fontWeight: '800',
  },
  checkboxText: {
    flex: 1,
    color: '#24364b',
    fontSize: 14,
    lineHeight: 20,
  },
  removeImageButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FF3B30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeImageText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  submitOptions: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  respondentSection: {
    marginBottom: 4,
  },
  optionButton: {
    borderWidth: 1,
    borderColor: '#e1e1e1',
    borderRadius: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flex: 1,
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  optionButtonSelected: {
    backgroundColor: '#007AFF',
    borderColor: '#007AFF',
  },
  optionButtonDisabled: {
    backgroundColor: '#f1f5f9',
    borderColor: '#cbd5e1',
  },
  optionText: {
    fontSize: 14,
    color: '#1a1a1a',
  },
  optionTextSelected: {
    color: '#fff',
  },
  optionTextDisabled: {
    color: '#94a3b8',
  },
  stepActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
    marginBottom: 30,
  },
  stepActionButton: {
    flex: 1,
    minHeight: 50,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  stepBackButton: {
    backgroundColor: '#eef2f7',
  },
  stepBackButtonText: {
    color: '#334155',
    fontSize: 15,
    fontWeight: '700',
  },
  stepContinueButton: {
    backgroundColor: '#007AFF',
  },
  stepContinueButtonFirst: {
    marginLeft: 'auto',
    maxWidth: '100%',
  },
  submitButton: {
    backgroundColor: '#007AFF',
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    marginTop: 20,
  },
  buttonDisabled: {
    backgroundColor: '#ccc',
  },
  submitButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});

export default BlotterScreen;
