import { CheckOutlined, EnvironmentOutlined, FileTextOutlined, SearchOutlined, TeamOutlined, UploadOutlined, UserAddOutlined, UserOutlined } from '@ant-design/icons';
import { Alert, Avatar, Button, Calendar, Card, Checkbox, Col, DatePicker, Divider, Empty, Form, Input, InputNumber, message, Modal, Popconfirm, Radio, Result, Row, Select, Space, Steps, Tag, Typography, Upload } from 'antd';
import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { useAuth } from '../contexts/AuthContext';
import api, { adminAPI } from '../services/api';
import VerifiedBadge from './VerifiedBadge';
import {
  finishSignatureOverlayDrag,
  moveSignatureOverlayDrag,
  startSignatureOverlayDrag
} from '../utils/signatureOverlay';

const { Title, Text } = Typography;
const { TextArea } = Input;
const { Step } = Steps;
const DRAFT_STORAGE_KEY = 'manualBlotterDraft';
const CERTIFICATION_TEXT = 'I hereby certify and acknowledge that all information stated is true, complete, and correct to the best of my personal knowledge and belief. I understand that any false, malicious, or fabricated statement made herein may subject me to appropriate legal action under applicable Philippine laws, and I authorize Barangay VII, Mercedes to record and process these details strictly for official Katarungang Pambarangay / peace and order documentation in accordance with the Data Privacy Act of 2012 (RA 10173).';
const ADMIN_CERTIFICATION_TEXT = 'I hereby certify that all information documented, encoded, and recorded in this system/report has been based from the official statements, declarations, and testimonies provided by the respective resident/complainant. This documentation serves as a formal record of the reported incident or inquiry and has been processed in accordance with standard administrative protocols and data privacy guidelines.';
const MEDIATION_SLOTS = ['09:00', '13:00'];
const MEDIATION_SLOT_LABELS = { '09:00': '9 AM', '13:00': '1 PM' };
const ACTIVE_MEDIATION_STATUSES = new Set(['ongoing', 'ongoing-2nd', 'ongoing-3rd', 'lupon']);

const getMediationNumberLabel = (mediationNumber) => {
  if (!Number.isSafeInteger(mediationNumber) || mediationNumber < 1) {
    return 'Mediation';
  }

  const lastTwoDigits = mediationNumber % 100;
  const suffix = lastTwoDigits >= 11 && lastTwoDigits <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' }[mediationNumber % 10] || 'th');

  return `${mediationNumber}${suffix} Mediation`;
};

const getScheduleDateKey = (date) => (
  typeof date === 'string' ? date.slice(0, 10) : dayjs(date).format('YYYY-MM-DD')
);

const getScheduleEventSlot = (event) => {
  if (MEDIATION_SLOTS.includes(event.slot)) {
    return event.slot;
  }

  const timeMatch = typeof event.time === 'string'
    ? /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(event.time.trim())
    : null;
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const meridiem = timeMatch[3]?.toUpperCase();
    if (meridiem === 'PM' && hour < 12) hour += 12;
    if (meridiem === 'AM' && hour === 12) hour = 0;
    return hour < 12 ? '09:00' : '13:00';
  }

  const date = dayjs(event.date);
  return date.isValid() && date.hour() >= 12 ? '13:00' : '09:00';
};

const RICH_TEXT_TOOLBAR = [
  [{ header: [1, 2, 3, false] }],
  ['bold', 'italic', 'underline', 'strike'],
  [{ align: [] }],
  [{ list: 'ordered' }, { list: 'bullet' }],
  ['blockquote', 'link', 'image'],
  ['clean']
];
const RICH_TEXT_FORMATS = [
  'header',
  'bold',
  'italic',
  'underline',
  'strike',
  'align',
  'list',
  'bullet',
  'blockquote',
  'link',
  'image',
  'signatureOverlay'
];

const SIGNATURE_PREFIX = 'data:image/svg+xml;utf8,';
const SUMMON_PAGE_MARGIN = 32;
const USER_SEARCH_PAGE_SIZE = 100;

const searchAllUserAccounts = async (filters) => {
  const searchParams = { ...filters, page: 1, limit: USER_SEARCH_PAGE_SIZE };
  const firstResponse = await adminAPI.searchUsers(searchParams);
  const firstData = firstResponse.data?.data;
  if (!firstResponse.data?.success || !Array.isArray(firstData?.users)) {
    throw new Error(firstResponse.data?.message || 'Unexpected response while searching user accounts');
  }

  const totalPages = firstData.pagination?.total;
  if (!Number.isInteger(totalPages) || totalPages < 0) {
    throw new Error('Unexpected pagination data while searching user accounts');
  }

  const users = [...firstData.users];
  for (let page = 2; page <= totalPages; page += 1) {
    const response = await adminAPI.searchUsers({ ...searchParams, page });
    const pageData = response.data?.data;
    if (!response.data?.success || !Array.isArray(pageData?.users)) {
      throw new Error(response.data?.message || 'Unexpected response while loading matching user accounts');
    }
    users.push(...pageData.users);
  }

  return users;
};

const formatAccountName = (user) => (
  [user.firstName, user.middleName, user.lastName].filter(Boolean).join(' ') || 'Name not provided'
);

const formatAccountAddress = (address) => {
  if (typeof address === 'string') {
    return address.trim() || 'Address not provided';
  }
  if (!address || typeof address !== 'object') {
    return 'Address not provided';
  }
  return [
    address.street,
    address.purok,
    address.barangay,
    address.city,
    address.province,
    address.zipCode
  ].filter(Boolean).join(', ') || 'Address not provided';
};

const parseSignaturePaths = (value) => {
  if (typeof value !== 'string' || !value.startsWith(SIGNATURE_PREFIX)) {
    return [];
  }

  try {
    const svg = decodeURIComponent(value.slice(SIGNATURE_PREFIX.length));
    return Array.from(svg.matchAll(/<path d="([^"]*)"/g), (match) => match[1]);
  } catch (error) {
    console.error('Failed to restore signature drawing:', error);
    return [];
  }
};

const SignaturePad = ({ value = '', onChange }) => {
  const [paths, setPaths] = useState(() => parseSignaturePaths(value));
  const [activePath, setActivePath] = useState('');
  const pathsRef = useRef(paths);
  const drawingPathRef = useRef('');

  useEffect(() => {
    const nextPaths = parseSignaturePaths(value);
    pathsRef.current = nextPaths;
    setPaths(nextPaths);
    setActivePath('');
    drawingPathRef.current = '';
  }, [value]);

  const getPoint = (event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(360, ((event.clientX - bounds.left) / bounds.width) * 360));
    const y = Math.max(0, Math.min(160, ((event.clientY - bounds.top) / bounds.height) * 160));
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };

  const handlePointerDown = (event) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingPathRef.current = `M ${getPoint(event)}`;
    setActivePath(drawingPathRef.current);
  };

  const handlePointerMove = (event) => {
    if (!drawingPathRef.current) {
      return;
    }

    drawingPathRef.current += ` L ${getPoint(event)}`;
    setActivePath(drawingPathRef.current);
  };

  const handlePointerUp = () => {
    if (!drawingPathRef.current) {
      return;
    }

    const nextPaths = [...pathsRef.current, drawingPathRef.current];
    pathsRef.current = nextPaths;
    setPaths(nextPaths);
    drawingPathRef.current = '';
    setActivePath('');
    const svgPaths = nextPaths
      .map((path) => `<path d="${path}" fill="none" stroke="#172b4d" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`)
      .join('');
    onChange?.(`${SIGNATURE_PREFIX}${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 160">${svgPaths}</svg>`)}`);
  };

  const clear = () => {
    pathsRef.current = [];
    drawingPathRef.current = '';
    setPaths([]);
    setActivePath('');
    onChange?.('');
  };

  return (
    <div>
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          drawingPathRef.current = '';
          setActivePath('');
        }}
        style={{
          position: 'relative',
          width: '100%',
          height: 160,
          border: '1px solid #d9d9d9',
          borderRadius: 8,
          backgroundColor: '#fff',
          cursor: 'crosshair',
          touchAction: 'none'
        }}
      >
        <svg width="100%" height="100%" viewBox="0 0 360 160">
          {[...paths, activePath].filter(Boolean).map((path, index) => (
            <path
              key={index}
              d={path}
              fill="none"
              stroke="#172b4d"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </svg>
        {paths.length === 0 && !activePath && (
          <span style={{ position: 'absolute', top: '45%', left: 0, right: 0, textAlign: 'center', color: '#999', pointerEvents: 'none' }}>
            Sign here
          </span>
        )}
      </div>
      <Button style={{ marginTop: 8 }} onClick={clear}>
        Clear Signature
      </Button>
    </div>
  );
};

const ManualComplaint = () => {
  const [form] = Form.useForm();
  const [templateForm] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [fileList, setFileList] = useState([]);
  const [mediationDate, setMediationDate] = useState(null);
  const [mediationTime, setMediationTime] = useState(null);
  const [scheduledMediationNumber, setScheduledMediationNumber] = useState(null);
  const [scheduleMonth, setScheduleMonth] = useState(() => dayjs().startOf('month'));
  const [scheduledEvents, setScheduledEvents] = useState([]);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchFirstName, setSearchFirstName] = useState('');
  const [searchLastName, setSearchLastName] = useState('');
  const [searchPhone, setSearchPhone] = useState('');
  const [searchEmail, setSearchEmail] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [residentSearchPerformed, setResidentSearchPerformed] = useState(false);
  const [selectedCitizen, setSelectedCitizen] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const residentSearchRequestIdRef = useRef(0);
  const [createAccountModalVisible, setCreateAccountModalVisible] = useState(false);
  const [createAccountLoading, setCreateAccountLoading] = useState(false);
  const [createAccountIdDocumentUrl, setCreateAccountIdDocumentUrl] = useState('');
  const [createAccountIdUploading, setCreateAccountIdUploading] = useState(false);
  // Defendant search states
  const [defendantSearchFirstName, setDefendantSearchFirstName] = useState('');
  const [defendantSearchLastName, setDefendantSearchLastName] = useState('');
  const [defendantSearchPhone, setDefendantSearchPhone] = useState('');
  const [defendantSearchEmail, setDefendantSearchEmail] = useState('');
  const [defendantSearchResults, setDefendantSearchResults] = useState([]);
  const [defendantSearchPerformed, setDefendantSearchPerformed] = useState(false);
  const [defendantSearchLoading, setDefendantSearchLoading] = useState(false);
  const [selectedDefendant, setSelectedDefendant] = useState(null);
  const [subpoenaTemplates, setSubpoenaTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('default');
  const [templateModalVisible, setTemplateModalVisible] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState(null);
  const [templateLogoDataUrl, setTemplateLogoDataUrl] = useState('');
  const [draftFormValues, setDraftFormValues] = useState({});
  const [submissionComplete, setSubmissionComplete] = useState(false);
  const [submittedCaseNumber, setSubmittedCaseNumber] = useState('');
  const [submittedBlotterValues, setSubmittedBlotterValues] = useState(null);
  const [submittedDefendantName, setSubmittedDefendantName] = useState('');
  const [submittedDefendantEmail, setSubmittedDefendantEmail] = useState('');
  const [submittedDefendantAddress, setSubmittedDefendantAddress] = useState('');
  const [sendingSubpoenaEmail, setSendingSubpoenaEmail] = useState(false);
  const isRestoringDraftRef = useRef(false);
  const isClearingFormRef = useRef(false);
  const defendantSearchRequestIdRef = useRef(0);
  const generationEditorRef = useRef(null);
  const generationSignatureDragRef = useRef(null);
  const templateEditorRef = useRef(null);
  const { user } = useAuth();

  const filingAgainstSomeone = Form.useWatch('filingAgainstSomeone', form);
  const filingPurpose = Form.useWatch('filingPurpose', form);
  const selectedCategory = Form.useWatch('category', form);
  const manualDefendantEntry = Form.useWatch('manualDefendantEntry', { form, preserve: true }) === true;
  const defendantIdentityUnknown = Form.useWatch('defendantIdentityUnknown', { form, preserve: true }) === true;
  const scheduleMonthKey = scheduleMonth.format('YYYY-MM');

  const bookedMediationSlotsByDate = useMemo(() => {
    const slotsByDate = new Map();
    scheduledEvents.forEach((event) => {
      if (!ACTIVE_MEDIATION_STATUSES.has(event.status) || !event.date) {
        return;
      }

      const dateKey = getScheduleDateKey(event.date);
      const slots = slotsByDate.get(dateKey) || new Set();
      slots.add(getScheduleEventSlot(event));
      slotsByDate.set(dateKey, slots);
    });
    return slotsByDate;
  }, [scheduledEvents]);
  const selectedMediationDateKey = mediationDate?.format('YYYY-MM-DD');
  const selectedDateBookedSlots = selectedMediationDateKey
    ? bookedMediationSlotsByDate.get(selectedMediationDateKey) || new Set()
    : new Set();

  const normalizeSharedTemplate = (template) => ({
    id: template.key || template.id,
    name: template.name || template.key || 'Template',
    subject: template.subjectTemplate || template.subject || '',
    body: template.bodyTemplate || template.body || '',
    logoDataUrl: template.headerImageUrl || template.logoDataUrl || '',
    headerImageAlt: template.headerImageAlt || '',
    isDefault: template.isDefault === true
  });

  const loadSharedTemplates = useCallback(async () => {
    try {
      const response = await adminAPI.getDocumentTemplates();
      if (response.data.success) {
        const sharedTemplates = (response.data.data?.templates || []).map(normalizeSharedTemplate);
        setSubpoenaTemplates(sharedTemplates);
      }
    } catch (error) {
      console.error('Failed to load shared document templates:', error);
    }
  }, []);

  const normalizeIncidentDateValue = (value) => {
    if (!value) {
      return null;
    }

    if (dayjs.isDayjs(value)) {
      return value;
    }

    const normalizedValue = dayjs(value);
    return normalizedValue.isValid() ? normalizedValue : null;
  };

  const resolveApiAssetUrl = (url) => {
    if (!url || /^https?:\/\//i.test(url)) return url;
    return new URL(url, api.defaults.baseURL).toString();
  };

  const normalizeMediationTimeValue = (value) => {
    if (!value) {
      return null;
    }

    if (dayjs.isDayjs(value)) {
      return value;
    }

    if (MEDIATION_SLOTS.includes(value)) {
      return dayjs(`2000-01-01T${value}:00`);
    }

    const normalizedValue = dayjs(value, ['HH:mm', 'HH:mm:ss', dayjs.ISO_8601], true);
    if (normalizedValue.isValid()) {
      return normalizedValue;
    }

    const fallbackValue = dayjs(value);
    return fallbackValue.isValid() ? fallbackValue : null;
  };

  const normalizeDraftValuesForForm = (values = {}) => ({
    ...values,
    incidentDate: normalizeIncidentDateValue(values.incidentDate),
    mediationTime: normalizeMediationTimeValue(values.mediationTime)
  });

  const isHtmlContent = (value = '') => /<[^>]+>/.test(value);

  const plainTextToHtml = (value = '') => String(value)
    .split('\n')
    .map((line) => (line.trim() ? line : '<br/>'))
    .join('');

  const templateBodyToEditorValue = (value = '') => {
    if (!value) {
      return '';
    }

    return isHtmlContent(value) ? value : plainTextToHtml(value);
  };

  const resolveUploadedImageUrl = (uploadResponse) => (
    uploadResponse?.data?.data?.image?.url
    || uploadResponse?.data?.data?.image?.secure_url
    || uploadResponse?.data?.data?.image?.secureUrl
    || uploadResponse?.data?.data?.image?.path
    || ''
  );

  const handleInsertImageToEditor = useCallback(async (editorRef) => {
    const input = document.createElement('input');
    input.setAttribute('type', 'file');
    input.setAttribute('accept', 'image/*');

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }

      try {
        const formData = new FormData();
        formData.append('image', file);

        const uploadResponse = await adminAPI.uploadSingleImage(formData);
        const imageUrl = resolveUploadedImageUrl(uploadResponse);

        if (!imageUrl) {
          message.error('Image upload succeeded but no URL was returned.');
          return;
        }

        const quill = editorRef.current?.getEditor();
        if (!quill) {
          message.error('Editor is not ready. Please try again.');
          return;
        }

        const selection = quill.getSelection(true);
        const insertIndex = selection ? selection.index : quill.getLength();
        quill.insertEmbed(insertIndex, 'image', imageUrl, 'user');
        quill.setSelection(insertIndex + 1, 0, 'user');
      } catch (error) {
        console.error('Image insert error:', error.response?.data || error);
        message.error(error.response?.data?.message || 'Failed to upload image');
      }
    };

    input.click();
  }, []);

  const generationEditorModules = useMemo(() => ({
    toolbar: {
      container: RICH_TEXT_TOOLBAR,
      handlers: {
        image: () => handleInsertImageToEditor(generationEditorRef)
      }
    }
  }), [handleInsertImageToEditor]);

  const templateEditorModules = useMemo(() => ({
    toolbar: {
      container: RICH_TEXT_TOOLBAR,
      handlers: {
        image: () => handleInsertImageToEditor(templateEditorRef)
      }
    }
  }), [handleInsertImageToEditor]);

  useEffect(() => {
    loadSharedTemplates();
  }, [loadSharedTemplates]);

  useEffect(() => {
    if (currentStep === 5 || templateModalVisible) {
      loadSharedTemplates();
    }
  }, [currentStep, templateModalVisible, loadSharedTemplates]);

  useEffect(() => {
    if (currentStep !== 3 || filingPurpose !== 'kp') {
      return undefined;
    }

    let isCurrentRequest = true;
    const [year, month] = scheduleMonthKey.split('-').map(Number);
    setScheduleLoading(true);
    setScheduleError('');

    adminAPI.getScheduledEvents({ month, year })
      .then((response) => {
        if (!response.data.success) {
          throw new Error(response.data.message || 'Failed to load scheduled mediations');
        }
        if (isCurrentRequest) {
          setScheduledEvents(response.data.data || []);
          setScheduleError('');
        }
      })
      .catch((error) => {
        console.error('Failed to load scheduled mediations:', error);
        if (isCurrentRequest) {
          setScheduledEvents([]);
          setScheduleError(error.response?.data?.message || 'Unable to load the mediation schedule.');
        }
      })
      .finally(() => {
        if (isCurrentRequest) {
          setScheduleLoading(false);
        }
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [currentStep, filingPurpose, scheduleMonthKey]);

  useEffect(() => {
    try {
      isRestoringDraftRef.current = true;

      const savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!savedDraft) {
        isRestoringDraftRef.current = false;
        return;
      }

      const parsedDraft = JSON.parse(savedDraft);
      if (!parsedDraft || typeof parsedDraft !== 'object') {
        isRestoringDraftRef.current = false;
        return;
      }

      if (parsedDraft.formValues) {
        const hydratedValues = normalizeDraftValuesForForm(parsedDraft.formValues);

        if (hydratedValues.subpoenaEnabled) {
          hydratedValues.subpoenaEnabled = true;
        }

        if (hydratedValues.sendSubpoenaEmail) {
          hydratedValues.sendSubpoenaEmail = true;
        }

        form.setFieldsValue(hydratedValues);
        setDraftFormValues(hydratedValues);
      }

      if (parsedDraft.currentStep !== undefined) {
        setCurrentStep(parsedDraft.currentStep);
      }

      if (parsedDraft.mediationDate) {
        const restoredMediationDate = dayjs(parsedDraft.mediationDate);
        if (restoredMediationDate.isValid()) {
          setMediationDate(restoredMediationDate);
          setScheduleMonth(restoredMediationDate.startOf('month'));
        }
      }

      if (parsedDraft.mediationTime) {
        setMediationTime(normalizeMediationTimeValue(parsedDraft.mediationTime));
      }

      if (Number.isSafeInteger(parsedDraft.scheduledMediationNumber)
        && parsedDraft.scheduledMediationNumber >= 1) {
        setScheduledMediationNumber(parsedDraft.scheduledMediationNumber);
      }

      if (parsedDraft.selectedDefendant) {
        setSelectedDefendant(parsedDraft.selectedDefendant);
      }

      if (parsedDraft.selectedTemplateId) {
        setSelectedTemplateId(parsedDraft.selectedTemplateId);
      }

      if (parsedDraft.templateLogoDataUrl) {
        setTemplateLogoDataUrl(parsedDraft.templateLogoDataUrl);
      }

      // Ensure hydration finishes before autosave can run again.
      setTimeout(() => {
        isRestoringDraftRef.current = false;
      }, 0);
    } catch (error) {
      console.error('Failed to restore manual blotter draft:', error);
      isRestoringDraftRef.current = false;
    }
  }, []);

  const persistDraft = (nextValues = {}, baseValues = null) => {
    if (isRestoringDraftRef.current || isClearingFormRef.current) {
      return;
    }

    const {
      selectedDefendant: nextSelectedDefendant,
      ...nextFormValues
    } = nextValues;
    const currentValues = baseValues || form.getFieldsValue(true);
    const mergedValues = normalizeDraftValuesForForm({ ...draftFormValues, ...currentValues, ...nextFormValues });

    setDraftFormValues(mergedValues);

    const draftPayload = {
      currentStep: nextValues.currentStep ?? currentStep,
      formValues: {
        ...mergedValues,
        incidentDate: mergedValues.incidentDate ? mergedValues.incidentDate.toISOString?.() || mergedValues.incidentDate : null,
        subpoenaEnabled: !!mergedValues.subpoenaEnabled,
        sendSubpoenaEmail: !!mergedValues.sendSubpoenaEmail
      },
      mediationDate: nextValues.mediationDate !== undefined
        ? nextValues.mediationDate
        : mediationDate ? mediationDate.format('YYYY-MM-DD') : null,
      mediationTime: nextValues.mediationTime !== undefined
        ? nextValues.mediationTime
        : mediationTime ? mediationTime.format('HH:mm') : null,
      scheduledMediationNumber: nextValues.scheduledMediationNumber !== undefined
        ? nextValues.scheduledMediationNumber
        : scheduledMediationNumber,
      selectedDefendant: nextSelectedDefendant !== undefined ? nextSelectedDefendant : selectedDefendant,
      selectedTemplateId,
      templateLogoDataUrl
    };

    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftPayload));
  };

  const handleGenerationSignaturePointerDown = (event) => (
    startSignatureOverlayDrag(
      event,
      generationEditorRef,
      generationSignatureDragRef,
      -SUMMON_PAGE_MARGIN
    )
  );
  const handleGenerationSignaturePointerMove = (event) => (
    moveSignatureOverlayDrag(event, generationEditorRef, generationSignatureDragRef)
  );
  const finishGenerationSignatureDrag = (event) => (
    finishSignatureOverlayDrag(
      event,
      generationEditorRef,
      generationSignatureDragRef,
      (content) => {
        form.setFieldsValue({ subpoenaBody: content });
        persistDraft({ subpoenaBody: content });
      }
    )
  );

  useEffect(() => {
    if (isRestoringDraftRef.current || Object.keys(draftFormValues).length === 0) {
      return;
    }

    form.setFieldsValue(normalizeDraftValuesForForm(draftFormValues));
  }, [currentStep]);

  const clearDraft = () => {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  };

  const clearSubmittedFormInputs = () => {
    isClearingFormRef.current = true;
    clearDraft();
    setDraftFormValues({});
    setCurrentStep(0);
    setFileList([]);
    setMediationDate(null);
    setMediationTime(null);
    setScheduledMediationNumber(null);
    setSearchTerm('');
    setSearchFirstName('');
    setSearchLastName('');
    setSearchPhone('');
    setSearchEmail('');
    setSearchResults([]);
    setResidentSearchPerformed(false);
    residentSearchRequestIdRef.current += 1;
    setSearchLoading(false);
    setSelectedCitizen(null);
    setDefendantSearchFirstName('');
    setDefendantSearchLastName('');
    setDefendantSearchPhone('');
    setDefendantSearchEmail('');
    setDefendantSearchResults([]);
    setDefendantSearchPerformed(false);
    defendantSearchRequestIdRef.current += 1;
    setDefendantSearchLoading(false);
    setSelectedDefendant(null);
    setSelectedTemplateId('default');
    setTemplateLogoDataUrl('');
    setSendingSubpoenaEmail(false);
    form.resetFields();
    templateForm.resetFields();

    window.setTimeout(() => {
      isClearingFormRef.current = false;
    }, 0);
  };

  const handleClearFilledFields = () => {
    isClearingFormRef.current = true;
    clearDraft();
    setDraftFormValues({});
    setCurrentStep(0);
    setFileList([]);
    setMediationDate(null);
    setMediationTime(null);
    setScheduledMediationNumber(null);
    setSearchTerm('');
    setSearchFirstName('');
    setSearchLastName('');
    setSearchPhone('');
    setSearchEmail('');
    setSearchResults([]);
    setResidentSearchPerformed(false);
    residentSearchRequestIdRef.current += 1;
    setSearchLoading(false);
    setSelectedCitizen(null);
    setDefendantSearchFirstName('');
    setDefendantSearchLastName('');
    setDefendantSearchPhone('');
    setDefendantSearchEmail('');
    setDefendantSearchResults([]);
    setDefendantSearchPerformed(false);
    defendantSearchRequestIdRef.current += 1;
    setDefendantSearchLoading(false);
    setSelectedDefendant(null);
    setSelectedTemplateId('default');
    setTemplateLogoDataUrl('');
    setSubmissionComplete(false);
    setSubmittedCaseNumber('');
    setSubmittedBlotterValues(null);
    setSubmittedDefendantName('');
    setSubmittedDefendantEmail('');
    setSubmittedDefendantAddress('');
    setSendingSubpoenaEmail(false);
    form.resetFields();
    templateForm.resetFields();

    window.setTimeout(() => {
      isClearingFormRef.current = false;
    }, 0);

    message.success('Manual blotter fields cleared');
  };

  const getSavedDraftValues = () => {
    try {
      const savedDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!savedDraft) {
        return {};
      }

      const parsedDraft = JSON.parse(savedDraft);
      return parsedDraft?.formValues || {};
    } catch (error) {
      console.error('Failed to read saved draft values:', error);
      return {};
    }
  };

  const formatAddress = (address = '') => {
    if (!address || typeof address === 'string') {
      return address || '';
    }

    return [
      address.street,
      address.purok,
      address.barangay,
      address.city,
      address.province,
      address.zipCode
    ]
      .map((value) => (value || '').toString().trim())
      .filter(Boolean)
      .join(', ');
  };

  const getDefendantDisplayName = (values = {}) => {
    const manualDefendantName = [values.defendantFirstName, values.defendantLastName]
      .filter(Boolean)
      .map((name) => name.trim())
      .join(' ');

    return selectedDefendant
      ? `${selectedDefendant.firstName || ''} ${selectedDefendant.lastName || ''}`.trim()
      : manualDefendantName || values.defendantName || (values.defendantIdentityUnknown ? 'Unknown Defendant' : 'Defendant');
  };

  const getDefendantDisplayAddress = (values = {}) => (
    formatAddress(selectedDefendant?.address) || values.defendantAddress || submittedDefendantAddress || ''
  );

  const buildDefaultSubpoenaBody = (values = {}) => {
    const complainant = values.citizenName || 'Complainant/Plaintiff';
    const respondent = getDefendantDisplayName(values);
    const dateText = mediationDate ? mediationDate.format('MMMM DD, YYYY') : '[Set Date]';
    const timeText = mediationTime ? mediationTime.format('HH:mm') : '[Set Time]';
    const venueText = values.location || '[Set Venue]';

    return [
      'Republic of the Philippines',
      'BarangayConnect - Notice of Mediation/Summon',
      '',
      `Case: ${submittedCaseNumber || 'Manual Blotter Case'}`,
      `Complainant/Plaintiff: ${complainant}`,
      `Defendant/Respondent: ${respondent}`,
      '',
      'TO THE PARTIES:',
      'You are hereby required to appear for mediation regarding the above case.',
      '',
      `Date: ${dateText}`,
      `Time: ${timeText}`,
      `Venue: ${venueText}`,
      '',
      'Failure to appear may result in appropriate action based on barangay procedures.',
      '',
      'Issued by:',
      `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Barangay Administrator',
      `Generated on: ${new Date().toLocaleString()}`
    ].join('\n');
  };

  const getTemplateTokens = (values = {}) => {
    const complainant = values.citizenName || 'Complainant/Plaintiff';
    const defendant = getDefendantDisplayName(values);
    const complainantAddress = values.citizenAddress || values.complainantAddress || '';
    const defendantAddress = getDefendantDisplayAddress(values);
    const logoHtml = templateLogoDataUrl
      ? `<img src="${templateLogoDataUrl}" alt="${values.templateLogoAlt || 'Municipality Logo'}" style="max-height: 90px; max-width: 260px; object-fit: contain; display: inline-block;" />`
      : '';
    const todayDate = dayjs().format('MMMM DD, YYYY');
    const caseNumberValue = submittedCaseNumber || 'Manual Blotter Case';

    return {
      '{{case_title}}': caseNumberValue,
      '{{caseNumber}}': caseNumberValue,
      '{{complainant_name}}': complainant,
      '{{complainantName}}': complainant,
      '{{complainantAddress}}': complainantAddress,
      '{{defendant_name}}': defendant,
      '{{defendantName}}': defendant,
      '{{defendantAddress}}': defendantAddress,
      '{{mediation_date}}': mediationDate ? mediationDate.format('MMMM DD, YYYY') : '[Set Date]',
      '{{scheduleDate}}': mediationDate ? mediationDate.format('MMMM DD, YYYY') : '[Set Date]',
      '{{mediation_time}}': mediationTime ? mediationTime.format('HH:mm') : '[Set Time]',
      '{{scheduleTime}}': mediationTime ? mediationTime.format('HH:mm') : '[Set Time]',
      '{{venue}}': values.location || '[Set Venue]',
      '{{today}}': todayDate,
      '{{todayDate}}': todayDate,
      '{{admin_name}}': `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Barangay Administrator',
      '{{generated_at}}': new Date().toLocaleString(),
      '{{logoHtml}}': logoHtml
    };
  };

  const applyTokens = (templateText, values = {}, template = null) => {
    const tokens = getTemplateTokens(values);
    let output = templateText || '';

    const logoHtml = template?.logoDataUrl
      ? `<img src="${template.logoDataUrl}" alt="${template?.headerImageAlt || 'Municipality Logo'}" style="max-height: 90px; max-width: 260px; object-fit: contain; display: inline-block;" />`
      : tokens['{{logoHtml}}'];

    output = output.split('{{logoHtml}}').join(logoHtml);

    Object.entries(tokens).forEach(([token, value]) => {
      if (token === '{{logoHtml}}') {
        return;
      }
      output = output.split(token).join(value);
    });

    return output;
  };

  const getSelectedTemplate = () => {
    if (selectedTemplateId === 'default') {
      return {
        id: 'default',
        name: 'Default Template',
        subject: 'Summon Notice - {{case_title}}',
        body: buildDefaultSubpoenaBody(form.getFieldsValue(true)),
        logoDataUrl: ''
      };
    }

    return subpoenaTemplates.find((template) => template.id === selectedTemplateId) || null;
  };

  const loadTemplateIntoEditor = (templateId) => {
    const template = templateId === 'default'
      ? {
          id: 'default',
          name: 'Default Template',
          subject: 'Summon Notice - {{case_title}}',
          body: buildDefaultSubpoenaBody(form.getFieldsValue(true)),
          logoDataUrl: ''
        }
      : subpoenaTemplates.find((item) => item.id === templateId) || null;

    if (!template) {
      return;
    }

    form.setFieldsValue({
      subpoenaSubject: template.subject || 'Summon Notice - {{case_title}}',
      subpoenaBody: templateBodyToEditorValue(template.body || '')
    });

    persistDraft({
      subpoenaSubject: template.subject || 'Summon Notice - {{case_title}}',
      subpoenaBody: templateBodyToEditorValue(template.body || '')
    });
  };



  const getSubmittedGenerationValues = () => {
    const baseValues = {
      ...(submittedBlotterValues || {}),
      title: submittedCaseNumber || 'Manual Blotter Case',
      caseNumber: submittedCaseNumber || 'Manual Blotter Case',
      defendantName: submittedDefendantName || submittedBlotterValues?.defendantName || 'Defendant',
      defendantEmail: submittedDefendantEmail || submittedBlotterValues?.defendantEmail || '',
      defendantAddress: submittedDefendantAddress || submittedBlotterValues?.defendantAddress || ''
    };

    return baseValues;
  };

  const openSubpoenaGenerationPage = () => {
    const template = getSelectedTemplate();

    form.setFieldsValue({
      subpoenaSubject: template?.subject || 'Summon Notice - {{caseNumber}}',
      subpoenaBody: templateBodyToEditorValue(template?.body || '')
    });

    setCurrentStep(5);
  };

  const handleSendSubpoenaEmail = async () => {
    const values = form.getFieldsValue(true);
    const subject = values.subpoenaSubject || '';
    const body = values.subpoenaBody || '';
    const defendantEmail = submittedDefendantEmail || submittedBlotterValues?.defendantEmail || '';

    if (!submittedCaseNumber) {
      message.error('Missing case number for email sending.');
      return;
    }

    if (!defendantEmail) {
      message.warning('No defendant email is available for this blotter.');
      return;
    }

    if (!subject || !body) {
      message.warning('Please generate or fill out the summon letter before sending it by email.');
      return;
    }

    setSendingSubpoenaEmail(true);
    try {
      const response = await adminAPI.sendSubpoenaEmail(submittedCaseNumber, {
        subject,
        body,
        defendantEmail
      });

      if (response.data.success) {
        message.success('Summon letter sent to the defendant successfully');
      } else {
        message.error(response.data.message || 'Failed to send summon email');
      }
    } catch (error) {
      console.error('Error sending subpoena email:', error.response?.data || error);
      message.error(error.response?.data?.message || 'Failed to send summon email');
    } finally {
      setSendingSubpoenaEmail(false);
    }
  };

  const readFileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });

  const handleTemplateLogoUpload = async (file) => {
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setTemplateLogoDataUrl(dataUrl);
      persistDraft({ templateLogoDataUrl: dataUrl });
      message.success('Logo uploaded');
    } catch (error) {
      message.error('Failed to upload logo');
    }

    return false;
  };

  const resetTemplateEditor = () => {
    setEditingTemplateId(null);
    setTemplateLogoDataUrl('');
    templateForm.resetFields();
  };

  const openNewTemplateEditor = () => {
    resetTemplateEditor();
    templateForm.setFieldsValue({
      name: '',
      subject: 'Summon Notice - {{case_title}}',
      body: templateBodyToEditorValue([
        'Republic of the Philippines',
        'BarangayConnect - Notice of Mediation/Summon',
        '',
        'Case: {{case_title}}',
        'Complainant/Plaintiff: {{complainant_name}}',
        'Defendant/Respondent: {{defendant_name}}',
        '',
        'Date: {{mediation_date}}',
        'Time: {{mediation_time}}',
        'Venue: {{venue}}',
        '',
        'Issued by: {{admin_name}}',
        'Generated on: {{generated_at}}'
      ].join('\n'))
    });
  };

  const openEditTemplateEditor = (template) => {
    setEditingTemplateId(template.id);
    setTemplateLogoDataUrl(template.logoDataUrl || '');
    templateForm.setFieldsValue({
      name: template.name,
      subject: template.subject,
      body: templateBodyToEditorValue(template.body)
    });
  };

  const saveTemplate = async () => {
    try {
      const values = await templateForm.validateFields();
      const payload = {
        name: values.name,
        subjectTemplate: values.subject,
        bodyTemplate: values.body,
        headerImageUrl: templateLogoDataUrl || '',
        headerImageAlt: 'Municipality Logo'
      };

      let templateKey = editingTemplateId;

      if (editingTemplateId) {
        const response = await adminAPI.updateDocumentTemplate(editingTemplateId, payload);
        templateKey = response?.data?.data?.template?.key || editingTemplateId;
      } else {
        const response = await adminAPI.createDocumentTemplate(payload);
        templateKey = response?.data?.data?.template?.key || '';
      }

      await loadSharedTemplates();

      if (templateKey) {
        setSelectedTemplateId(templateKey);
        persistDraft({ selectedTemplateId: templateKey, templateLogoDataUrl: templateLogoDataUrl || '' });
      }

      message.success('Template saved successfully');
      resetTemplateEditor();
    } catch (error) {
      if (!error?.errorFields) {
        console.error('Failed to save template:', error);
        message.error(error?.response?.data?.message || 'Failed to save template');
      }
    }
  };

  const deleteTemplate = async (templateId) => {
    if (!templateId || templateId === 'default') {
      message.error('This template cannot be deleted.');
      return;
    }

    try {
      const response = await adminAPI.deleteDocumentTemplate(templateId);
      setSubpoenaTemplates((currentTemplates) => currentTemplates.filter((template) => template.id !== templateId));

      if (selectedTemplateId === templateId) {
        setSelectedTemplateId('default');
        persistDraft({ selectedTemplateId: 'default' });
      }

      if (editingTemplateId === templateId) {
        resetTemplateEditor();
      }

      message.success(response.data?.message || 'Template deleted');
    } catch (error) {
      console.error('Failed to delete template:', error);
      message.error(error?.response?.data?.message || 'Failed to delete template');
    }
  };

  const handleTemplateSelectChange = (templateId) => {
    setSelectedTemplateId(templateId);
    persistDraft({ selectedTemplateId: templateId });
  };

  const applyTemplateAndPersist = (templateId) => {
    handleTemplateSelectChange(templateId);
    loadTemplateIntoEditor(templateId);
  };

  const ensureTemplateSelected = () => {
    if (selectedTemplateId !== 'default' && !subpoenaTemplates.some((template) => template.id === selectedTemplateId)) {
      setSelectedTemplateId('default');
      persistDraft({ selectedTemplateId: 'default' });
    }
  };

  const categorySubcategories = {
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
  const complaintTypes = Object.keys(categorySubcategories);

  const handleUploadChange = ({ fileList: newFileList }) => {
    setFileList(newFileList);
  };

  const isVideoFile = (fileItem) => {
    const mimeType = fileItem?.type || fileItem?.originFileObj?.type || '';
    const fileName = (fileItem?.name || fileItem?.filename || '').toLowerCase();
    return mimeType.startsWith('video/') || /\.(mp4|mov|avi|mkv|webm|m4v)$/i.test(fileName);
  };

  const getFilePreviewUrl = (fileItem) => {
    if (fileItem?.url) return fileItem.url;
    if (fileItem?.thumbUrl) return fileItem.thumbUrl;
    if (fileItem?.originFileObj) {
      if (!fileItem.localPreviewUrl) {
        fileItem.localPreviewUrl = URL.createObjectURL(fileItem.originFileObj);
      }
      return fileItem.localPreviewUrl;
    }
    return null;
  };

  const handleUserSearch = async () => {
    if (!searchFirstName.trim() && !searchLastName.trim() && !searchPhone.trim() && !searchEmail.trim()) {
      message.warning('Enter at least one resident search field.');
      return;
    }

    const requestId = ++residentSearchRequestIdRef.current;
    setSearchResults([]);
    setResidentSearchPerformed(false);
    setSearchLoading(true);
    try {
      const users = await searchAllUserAccounts({
        firstName: searchFirstName.trim() || undefined,
        lastName: searchLastName.trim() || undefined,
        phoneNumber: searchPhone.trim() || undefined,
        email: searchEmail.trim() || undefined
      });
      if (requestId === residentSearchRequestIdRef.current) {
        setSearchResults(users);
        setResidentSearchPerformed(true);
        if (users.length === 0) {
          message.info('No existing users found with that search term');
        }
      }
    } catch (error) {
      if (requestId === residentSearchRequestIdRef.current) {
        if (error.response?.status === 429) {
          message.error('Too many search requests. Please wait a moment and try again.');
        } else {
          message.error(error.response?.data?.message || error.message || 'Failed to search users');
        }
      }
    } finally {
      if (requestId === residentSearchRequestIdRef.current) {
        setSearchLoading(false);
      }
    }
  };

  const handleSelectUser = (selectedUser) => {
    residentSearchRequestIdRef.current += 1;
    setSearchLoading(false);
    setResidentSearchPerformed(false);
    setSelectedCitizen(selectedUser);
    const address = selectedUser.address || {};
    const completeAddress = [
      address.street,
      address.purok,
      address.barangay,
      address.city,
      address.province,
      address.zipCode
    ]
      .map((value) => (value || '').toString().trim())
      .filter(Boolean)
      .join(', ');

    form.setFieldsValue({
      citizenUserId: selectedUser._id,
      citizenFirstName: selectedUser.firstName || '',
      citizenMiddleName: selectedUser.middleName || '',
      citizenLastName: selectedUser.lastName || '',
      citizenName: `${selectedUser.firstName} ${selectedUser.middleName ? selectedUser.middleName + ' ' : ''}${selectedUser.lastName}`,
      citizenContact: selectedUser.phoneNumber || '',
      citizenEmail: selectedUser.email || '',
      citizenBarangay: address.barangay || '',
      citizenPurok: address.purok || '',
      citizenStreet: address.street || '',
      citizenAddress: completeAddress,
    });
    setSearchResults([]);
    setSearchFirstName('');
    setSearchLastName('');
    setSearchPhone('');
    setSearchEmail('');
    persistDraft();
    message.success('Resident information loaded');
  };

  const clearSelectedCitizen = () => {
    residentSearchRequestIdRef.current += 1;
    setSelectedCitizen(null);
    setSearchResults([]);
    setResidentSearchPerformed(false);
    setSearchLoading(false);
    form.setFieldsValue({
      citizenUserId: undefined,
      citizenFirstName: '',
      citizenMiddleName: '',
      citizenLastName: '',
      citizenName: '',
      citizenContact: '',
      citizenEmail: '',
      citizenBarangay: '',
      citizenPurok: '',
      citizenStreet: '',
      citizenAddress: ''
    });
  };

  const handleCreateAccountIdUpload = async (file) => {
    setCreateAccountIdUploading(true);
    try {
      const uploadForm = new FormData();
      uploadForm.append('image', file, file.name || 'resident-valid-id.jpg');
      const response = await adminAPI.uploadSingleImage(uploadForm);
      const imageUrl = response.data?.data?.image?.url;
      if (!imageUrl) {
        throw new Error('No ID image URL returned from upload');
      }
      setCreateAccountIdDocumentUrl(imageUrl);
      message.success('Valid ID attached');
    } catch (error) {
      message.error(error.response?.data?.message || error.message || 'Failed to upload valid ID');
    } finally {
      setCreateAccountIdUploading(false);
    }
  };

  const handleCreateAccount = async (values) => {
    if (!createAccountIdDocumentUrl) {
      message.error('Attach a valid ID before creating this resident account.');
      return;
    }

    setCreateAccountLoading(true);
    try {
      const userData = {
        firstName: values.firstName,
        middleName: values.middleName,
        lastName: values.lastName,
        dateOfBirth: values.dateOfBirth?.format('YYYY-MM-DD') || '',
        occupation: values.occupation || '',
        email: values.email || undefined,
        password: values.password || undefined,
        phoneNumber: values.phoneNumber,
        address: {
          barangay: values.barangay,
          purok: values.purok,
          street: values.street || '',
          city: values.city || 'Default City',
          province: values.province || 'Default Province'
        },
        idDocumentUrl: createAccountIdDocumentUrl
      };

      const response = await adminAPI.createUser(userData);
      
      if (response.data.success) {
        message.success('Account created successfully! User details have been filled.');
        setCreateAccountModalVisible(false);
        setCreateAccountIdDocumentUrl('');
        const searchResponse = await adminAPI.getUsers({
          phoneNumber: userData.phoneNumber,
          email: userData.email || undefined,
          limit: 10
        });
        const createdResident = (searchResponse.data?.data?.users || []).find((resident) => resident.phoneNumber === userData.phoneNumber);
        if (createdResident) {
          handleSelectUser(createdResident);
        } else {
          message.info('Resident account created. Search by phone number or email to select it.');
        }
      } else {
        message.error(response.data.message || 'Failed to create account');
      }
    } catch (error) {
      console.error('Create account error:', error);
      const serverMessage = error.response?.data?.message;
      const validationErrors = error.response?.data?.errors?.map(err => err.msg).join(', ');
      message.error(validationErrors || serverMessage || 'Failed to create account');
    } finally {
      setCreateAccountLoading(false);
    }
  };

  const clearDefendantSearchResults = () => {
    defendantSearchRequestIdRef.current += 1;
    setDefendantSearchResults([]);
    setDefendantSearchPerformed(false);
    setDefendantSearchLoading(false);
  };

  const handleDefendantSearch = async () => {
    const searchFilters = {
      firstName: defendantSearchFirstName.trim(),
      lastName: defendantSearchLastName.trim(),
      phoneNumber: defendantSearchPhone.trim(),
      email: defendantSearchEmail.trim()
    };
    const searchParams = Object.fromEntries(
      Object.entries(searchFilters).filter(([, value]) => value)
    );

    if (Object.keys(searchParams).length === 0) {
      message.warning('Enter a first name, last name, phone number, or email to search');
      return;
    }
    const requestId = ++defendantSearchRequestIdRef.current;
    setDefendantSearchResults([]);
    setDefendantSearchPerformed(false);
    setDefendantSearchLoading(true);
    setDefendantSearchPerformed(true);
    try {
      const users = await searchAllUserAccounts(searchParams);
      if (requestId === defendantSearchRequestIdRef.current) {
        setDefendantSearchResults(users);
        setDefendantSearchPerformed(true);
        if (users.length === 0) {
          message.info('No users found with that search term');
        }
      }
    } catch (error) {
      if (requestId === defendantSearchRequestIdRef.current) {
        message.error(error.response?.data?.message || error.message || 'Failed to search users');
      }
    } finally {
      if (requestId === defendantSearchRequestIdRef.current) {
        setDefendantSearchLoading(false);
      }
    }
  };

  const handleSelectDefendant = (defendant) => {
    setSelectedDefendant(defendant);
    clearDefendantSearchResults();
    setDefendantSearchFirstName('');
    setDefendantSearchLastName('');
    setDefendantSearchPhone('');
    setDefendantSearchEmail('');
    form.setFieldsValue({
      manualDefendantEntry: false,
      defendantIdentityUnknown: false,
      defendantFirstName: undefined,
      defendantLastName: undefined,
      defendantAddress: undefined,
      defendantPhoneNumber: undefined,
      defendantRelationship: undefined,
      defendantIdentificationDescription: undefined,
      filingPurpose: undefined
    });
    setMediationDate(null);
    setMediationTime(null);
    setScheduledMediationNumber(null);
    persistDraft({
      selectedDefendant: defendant,
      manualDefendantEntry: false,
      defendantIdentityUnknown: false,
      filingPurpose: undefined,
      mediationDate: null,
      mediationTime: null,
      scheduledMediationNumber: null
    });
    message.success(`${defendant.firstName} ${defendant.lastName} selected as defendant`);
  };

  const handleEnterManualDefendant = () => {
    clearDefendantSearchResults();
    setSelectedDefendant(null);
    setMediationDate(null);
    setMediationTime(null);
    setScheduledMediationNumber(null);
    const manualDefendantFormValues = {
      manualDefendantEntry: true,
      defendantIdentityUnknown: false,
      defendantFirstName: '',
      defendantLastName: '',
      defendantAddress: '',
      defendantPhoneNumber: '',
      defendantRelationship: '',
      defendantIdentificationDescription: '',
      filingPurpose: undefined,
      mediationNotes: ''
    };
    form.setFieldsValue(manualDefendantFormValues);
    persistDraft({
      selectedDefendant: null,
      ...manualDefendantFormValues,
      mediationDate: null,
      mediationTime: null,
      scheduledMediationNumber: null
    });
  };

  const handleReturnToDefendantSearch = () => {
    clearDefendantSearchResults();
    const searchFormValues = {
      manualDefendantEntry: false,
      defendantIdentityUnknown: false,
      defendantFirstName: undefined,
      defendantLastName: undefined,
      defendantAddress: undefined,
      defendantPhoneNumber: undefined,
      defendantRelationship: undefined,
      defendantIdentificationDescription: undefined,
      filingPurpose: undefined,
      mediationNotes: ''
    };
    form.setFieldsValue(searchFormValues);
    setMediationDate(null);
    setMediationTime(null);
    setScheduledMediationNumber(null);
    persistDraft({
      ...searchFormValues,
      mediationDate: null,
      mediationTime: null,
      scheduledMediationNumber: null
    });
  };

  const handlePrintSubpoena = () => {
    const values = form.getFieldsValue(true);
    const selectedTemplate = getSelectedTemplate();
    const subject = values.subpoenaSubject || applyTokens(selectedTemplate?.subject || 'Summon Notice - {{case_title}}', values, selectedTemplate);
    const body = values.subpoenaBody || (selectedTemplateId === 'default'
      ? buildDefaultSubpoenaBody(values)
      : applyTokens(selectedTemplate?.body || '', values, selectedTemplate));
    const complainantName = values.citizenName || 'Complainant/Plaintiff';
    const defendantName = getDefendantDisplayName(values);

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      message.error('Unable to open print preview. Please allow pop-ups for this site.');
      return;
    }

    const safeText = (text) => (text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const isHtmlBody = /<[^>]+>/.test(body);
    const bodyHtml = isHtmlBody
      ? body
      : `<pre style="white-space: pre-wrap; margin: 0;">${safeText(body)}</pre>`;

    printWindow.document.write(`
      <!doctype html>
      <html>
      <head>
        <title>${safeText(subject)}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: ${SUMMON_PAGE_MARGIN}px; line-height: 1.5; }
          .header { text-align: center; margin-bottom: 24px; }
          .meta { margin-bottom: 16px; }
          .label { font-weight: bold; }
          .content {
            position: relative;
            min-height: 280px;
            overflow: visible;
            white-space: pre-wrap;
            border: 1px solid #ddd;
            padding: 16px;
            border-radius: 6px;
          }
          .content .document-signature-overlay {
            position: absolute;
            z-index: 5;
            display: block;
          }
          .content .document-signature-overlay img {
            display: block;
            width: 100%;
            height: auto;
          }
        </style>
      </head>
      <body>
        <div class="header">
          ${selectedTemplate?.logoDataUrl ? `<img src="${selectedTemplate.logoDataUrl}" alt="Barangay Logo" style="max-height: 90px; margin-bottom: 12px;" />` : ''}
          <h2>Summon / Mediation Notice</h2>
          <h3>${safeText(subject)}</h3>
        </div>
        <div class="meta"><span class="label">Complainant/Plaintiff:</span> ${safeText(complainantName)}</div>
        <div class="meta"><span class="label">Defendant:</span> ${safeText(defendantName)}</div>
        <div class="meta"><span class="label">Printed on:</span> ${safeText(new Date().toLocaleString())}</div>
        <div class="content">${bodyHtml}</div>
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const onFinish = async (values) => {
    setLoading(true);
    try {
      const draftValues = getSavedDraftValues();
      const submissionValues = {
        ...draftValues,
        ...draftFormValues,
        ...values
      };

      console.log('Submitting manual blotter:', submissionValues);

      let uploadedAttachments = [];
      if (fileList.length > 0) {
        const uploadFailures = [];

        for (const fileItem of fileList) {
          const rawFile = fileItem.originFileObj || fileItem;
          if (!rawFile) {
            uploadFailures.push({
              name: fileItem?.name || 'attachment',
              message: 'File object is missing'
            });
            continue;
          }

          try {
            const formData = new FormData();
            formData.append('attachment', rawFile, rawFile.name || fileItem.name || 'attachment');

            const uploadResponse = await adminAPI.uploadAttachment(formData);
            const attachment = uploadResponse.data?.data?.attachment;
            const attachmentUrl = [
              attachment?.url,
              attachment?.secure_url,
              attachment?.secureUrl,
              attachment?.webPath,
              attachment?.path
            ].find((candidate) => typeof candidate === 'string' && candidate.trim());
            if (attachment && attachmentUrl) {
              uploadedAttachments.push({ ...attachment, url: attachmentUrl.trim() });
            } else {
              uploadFailures.push({
                name: rawFile.name || fileItem.name || 'attachment',
                message: 'The upload response did not include a usable file URL'
              });
            }
          } catch (uploadError) {
            console.error('Attachment upload error:', uploadError.response?.data || uploadError);
            uploadFailures.push({
              name: rawFile.name || fileItem.name || 'attachment',
              message: uploadError.response?.data?.message || uploadError.message || 'Upload failed'
            });
          }
        }

        if (uploadFailures.length > 0) {
          const firstFailure = uploadFailures[0];
          message.warning(`${uploadFailures.length} attachment(s) were skipped. First issue: ${firstFailure.message}`);
        }

        if (fileList.length > 0 && uploadedAttachments.length === 0) {
          message.error('None of the selected attachments were uploaded. Please retry before submitting the blotter.');
          setLoading(false);
          return;
        }
      }

      const filingAgainstSomeone = submissionValues.filingAgainstSomeone === 'yes';
      const isForKpMediation = submissionValues.filingPurpose === 'kp';
      const isDefendantIdentityUnknown = submissionValues.defendantIdentityUnknown === true;
      const manualDefendantDetailsProvided = [
        submissionValues.defendantFirstName,
        submissionValues.defendantLastName,
        submissionValues.defendantAddress,
        submissionValues.defendantPhoneNumber,
        submissionValues.defendantRelationship,
        submissionValues.defendantIdentificationDescription
      ].some((value) => typeof value === 'string' && value.trim());
      const isManualDefendantEntry = submissionValues.manualDefendantEntry === true
        || (filingAgainstSomeone && !selectedDefendant && manualDefendantDetailsProvided);
      const manualDefendantName = [
        submissionValues.defendantFirstName,
        submissionValues.defendantLastName
      ].filter(Boolean).join(' ').trim();

      if (filingAgainstSomeone && !selectedDefendant && !isManualDefendantEntry) {
        message.error('Select a defendant account or enter the defendant information manually.');
        setLoading(false);
        return;
      }
      if (isDefendantIdentityUnknown && isForKpMediation) {
        message.error('An unidentified defendant must be logged for record purposes or police referral, not KP mediation.');
        setLoading(false);
        return;
      }
      if (!['record', 'kp'].includes(submissionValues.filingPurpose)) {
        message.error('Please select a filing purpose.');
        setLoading(false);
        return;
      }
      if (isDefendantIdentityUnknown && !submissionValues.defendantIdentificationDescription?.trim()) {
        message.error('Enter identifying details for the unknown defendant.');
        setLoading(false);
        return;
      }
      if (isForKpMediation && (!scheduledMediationNumber || !mediationDate || !mediationTime)) {
        message.error('Select a mediation number, date, and available time slot.');
        setLoading(false);
        return;
      }

      const blotterData = {
        title: submissionValues.title,
        description: submissionValues.description,
        blotterDescription: submissionValues.description,
        category: submissionValues.category || 'Others',
        subCategory: submissionValues.subCategory || '',
        location: submissionValues.location,
        reportedBy: submissionValues.citizenName,
        plaintiffName: submissionValues.citizenName,
        complainantName: submissionValues.citizenName,
        complainantId: submissionValues.citizenUserId || null,
        defendantName: selectedDefendant
          ? `${selectedDefendant.firstName} ${selectedDefendant.lastName}`
          : isManualDefendantEntry
            ? manualDefendantName || 'Unknown Defendant'
            : 'Not Applicable',
        manualDefendantEntry: isManualDefendantEntry,
        isDefendantIdentityUnknown,
        defendantFirstName: isManualDefendantEntry ? submissionValues.defendantFirstName?.trim() || '' : '',
        defendantLastName: isManualDefendantEntry ? submissionValues.defendantLastName?.trim() || '' : '',
        defendantAddress: isManualDefendantEntry ? submissionValues.defendantAddress?.trim() || '' : '',
        defendantPhoneNumber: isManualDefendantEntry ? submissionValues.defendantPhoneNumber?.trim() || '' : '',
        defendantRelationship: isManualDefendantEntry ? submissionValues.defendantRelationship?.trim() || '' : '',
        defendantIdentificationDescription: isDefendantIdentityUnknown
          ? submissionValues.defendantIdentificationDescription?.trim() || ''
          : '',
        incidentDate: submissionValues.incidentDate ? submissionValues.incidentDate.toISOString?.() || submissionValues.incidentDate : null,
        isFilingComplaintAgainstSomeone: filingAgainstSomeone,
        isForKpMediation,
        mediationRequired: isForKpMediation ? 'yes' : 'no',
        mediationNotes: isForKpMediation ? submissionValues.mediationNotes || '' : '',
        earliestMediationDate: isForKpMediation ? mediationDate.format('YYYY-MM-DD') : null,
        mediationTime: isForKpMediation ? mediationTime.format('HH:mm') : null,
        scheduledMediationNumber: isForKpMediation ? scheduledMediationNumber : null,
        defendant: selectedDefendant ? selectedDefendant._id : null,
        subpoenaEnabled: !!submissionValues.subpoenaEnabled,
        subpoenaSubject: submissionValues.subpoenaSubject,
        subpoenaBody: submissionValues.subpoenaBody,
        complainantEmail: submissionValues.citizenEmail,
        defendantEmail: selectedDefendant?.email,
        sendSubpoenaEmail: !!submissionValues.sendSubpoenaEmail,
        attachments: uploadedAttachments,
        eSignature: submissionValues.eSignature,
        certificationAcknowledged: submissionValues.certificationAcknowledged === true,
        adminCertificationAcknowledged: submissionValues.adminCertificationAcknowledged === true
      };

      const response = await adminAPI.createManualBlotter(blotterData);
      
      if (response.data.success) {
        setSubmittedBlotterValues({
          ...submissionValues,
          mediationDate: mediationDate ? mediationDate.format('MMMM DD, YYYY') : '',
          mediationTime: mediationTime ? mediationTime.format('HH:mm') : ''
        });
        setSubmittedDefendantName(getDefendantDisplayName(submissionValues));
        setSubmittedDefendantEmail(selectedDefendant?.email || '');
        setSubmittedDefendantAddress(getDefendantDisplayAddress(submissionValues));

        const emailResult = response.data.data.subpoenaEmailResult;
        if (emailResult && !emailResult.success) {
          message.warning(`Blotter logged, but summon email was not sent: ${emailResult.message || 'Email send failed'}`);
        }
        clearSubmittedFormInputs();
        
        const newCaseNumber = response.data.data.caseNumber || '';
        setSubmittedCaseNumber(newCaseNumber);
        setSubmissionComplete(true);
        setCurrentStep(4);

        clearDraft();
      } else {
        message.error(response.data.message || 'Failed to log blotter');
      }
    } catch (error) {
      console.error('Manual blotter submit error', error.response?.data || error);
      const serverMessage = error.response?.data?.message;
      const validationErrors = error.response?.data?.errors?.map(err => err.msg).join(', ');
      message.error(validationErrors || serverMessage || 'Error logging blotter');
    } finally {
      setLoading(false);
    }
  };

  const steps = [
    {
      title: 'Resident Information',
      content: (
        <>
          <div style={{ marginBottom: 16, padding: 16, backgroundColor: '#f9f9f9', borderRadius: 8 }}>
            <Text strong>Search Resident Account</Text>
            <div style={{ marginTop: 4 }}>
              <Text type="secondary">Search by name, last name, email address, or phone number. Any one field is enough; additional fields narrow the results.</Text>
            </div>
            <Row gutter={16} style={{ marginTop: 8 }}>
              <Col span={12}>
                <Input
                  placeholder="Name"
                  value={searchFirstName}
                  onChange={(event) => {
                    setSearchFirstName(event.target.value);
                    clearSelectedCitizen();
                  }}
                  onPressEnter={handleUserSearch}
                />
              </Col>
              <Col span={12}>
                <Input
                  placeholder="Last name"
                  value={searchLastName}
                  onChange={(event) => {
                    setSearchLastName(event.target.value);
                    clearSelectedCitizen();
                  }}
                  onPressEnter={handleUserSearch}
                />
              </Col>
            </Row>
            <Row gutter={16} style={{ marginTop: 8 }}>
              <Col span={12}>
                <Input
                  placeholder="Phone number"
                  value={searchPhone}
                  onChange={(event) => {
                    setSearchPhone(event.target.value);
                    clearSelectedCitizen();
                  }}
                  onPressEnter={handleUserSearch}
                />
              </Col>
              <Col span={12}>
                <Input
                  placeholder="Email address"
                  type="email"
                  value={searchEmail}
                  onChange={(event) => {
                    setSearchEmail(event.target.value);
                    clearSelectedCitizen();
                  }}
                  onPressEnter={handleUserSearch}
                />
              </Col>
            </Row>
            <Button 
              type="primary" 
              onClick={handleUserSearch} 
              loading={searchLoading}
              icon={<UserOutlined />}
              style={{ marginTop: 8 }}
              block
            >
              Search
            </Button>
            {searchResults.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <Text strong>Found {searchResults.length} matching account{searchResults.length === 1 ? '' : 's'}:</Text>
                <div style={{ marginTop: 8, maxHeight: 360, overflowY: 'auto' }}>
                  {searchResults.map(user => (
                    <Card key={user._id} size="small" style={{ marginBottom: 8 }}>
                      <Row gutter={[12, 12]} align="middle">
                        <Col xs={24} md={18}>
                          <Space align="start">
                            <Avatar src={resolveApiAssetUrl(user.profilePicture)} icon={<UserOutlined />} />
                            <div>
                              <Text strong>{formatAccountName(user)} <VerifiedBadge user={user} /></Text>
                              <div><Text type="secondary">Address: {formatAccountAddress(user.address)}</Text></div>
                              <div><Text type="secondary">Email: {user.email || 'Not provided'}</Text></div>
                              <div><Text type="secondary">Phone: {user.phoneNumber || 'Not provided'}</Text></div>
                            </div>
                          </Space>
                        </Col>
                        <Col xs={24} md={6}>
                          <Button type="primary" block onClick={() => handleSelectUser(user)}>
                            Select Resident
                          </Button>
                        </Col>
                      </Row>
                    </Card>
                  ))}
                </div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Select the matching resident to load their saved information.
                </Text>
              </div>
            )}
            {residentSearchPerformed && searchResults.length === 0 && !searchLoading && !selectedCitizen && (
              <div style={{ marginTop: 16, textAlign: 'center' }}>
                <Text type="secondary">No existing users found.</Text>
                <br />
                <Button 
                  type="primary" 
                  icon={<UserAddOutlined />} 
                  onClick={() => {
                    setCreateAccountIdDocumentUrl('');
                    setCreateAccountModalVisible(true);
                  }}
                  style={{ marginTop: 8 }}
                >
                  Create New Account
                </Button>
              </div>
            )}
          </div>

          {selectedCitizen ? (
            <Card
              size="small"
              title="Resident Information"
              extra={<Button type="link" onClick={clearSelectedCitizen}>Change resident</Button>}
              style={{ marginBottom: 16 }}
            >
              <Row gutter={[16, 12]} align="middle">
                <Col xs={24} sm={6} style={{ textAlign: 'center' }}>
                  <Avatar size={88} src={resolveApiAssetUrl(selectedCitizen.profilePicture)} icon={<UserOutlined />} />
                  <div style={{ marginTop: 6 }}><Text type="secondary">Profile Picture</Text></div>
                </Col>
                <Col xs={24} sm={18}>
                  <Title level={5} style={{ margin: 0 }}>
                    {selectedCitizen.firstName} {selectedCitizen.middleName ? `${selectedCitizen.middleName} ` : ''}{selectedCitizen.lastName}
                    <VerifiedBadge user={selectedCitizen} />
                  </Title>
                  <Text type="secondary">{selectedCitizen.verificationStatus || (selectedCitizen.isVerified ? 'Verified' : 'Pending verification')} · {selectedCitizen.isActive ? 'Active' : 'Inactive'}</Text>
                </Col>
                <Col xs={12}>
                  <Text strong>Date of Birth</Text><br />
                  <Text>{selectedCitizen.dateOfBirth ? new Date(selectedCitizen.dateOfBirth).toLocaleDateString() : 'N/A'}</Text>
                </Col>
                <Col xs={12}>
                  <Text strong>Occupation</Text><br />
                  <Text>{selectedCitizen.occupation || 'N/A'}</Text>
                </Col>
                <Col xs={12}>
                  <Text strong>Phone Number</Text><br />
                  <Text>{selectedCitizen.phoneNumber || 'N/A'}</Text>
                </Col>
                <Col xs={12}>
                  <Text strong>Email Address</Text><br />
                  <Text>{selectedCitizen.email || 'N/A'}</Text>
                </Col>
                <Col span={24}>
                  <Text strong>Address</Text><br />
                  <Text>{[selectedCitizen.address?.street, selectedCitizen.address?.purok, selectedCitizen.address?.barangay, selectedCitizen.address?.city, selectedCitizen.address?.province, selectedCitizen.address?.zipCode].filter(Boolean).join(', ') || 'N/A'}</Text>
                </Col>
                <Col xs={12}>
                  <Text strong>Verification Notes</Text><br />
                  <Text>{selectedCitizen.verificationNotes || 'N/A'}</Text>
                </Col>
                <Col xs={12}>
                  <Text strong>Registered</Text><br />
                  <Text>{selectedCitizen.createdAt ? new Date(selectedCitizen.createdAt).toLocaleDateString() : 'N/A'}</Text>
                </Col>
                <Col span={24}>
                  <Text strong>Valid ID</Text><br />
                  {selectedCitizen.idDocumentUrl ? (
                    <img
                      src={resolveApiAssetUrl(selectedCitizen.idDocumentUrl)}
                      alt="Resident valid ID"
                      style={{ display: 'block', maxWidth: '100%', maxHeight: 240, objectFit: 'contain', marginTop: 8, border: '1px solid #f0f0f0' }}
                    />
                  ) : <Text type="secondary">No ID image attached</Text>}
                </Col>
              </Row>
            </Card>
          ) : (
            <Empty description="Search for and select a resident account to continue." />
          )}

          <Form.Item name="citizenUserId" hidden><Input /></Form.Item>
          <Form.Item name="citizenFirstName" hidden><Input /></Form.Item>
          <Form.Item name="citizenMiddleName" hidden><Input /></Form.Item>
          <Form.Item name="citizenLastName" hidden><Input /></Form.Item>
          <Form.Item name="citizenName" hidden rules={[{ required: true, message: 'Select a resident account' }]}><Input /></Form.Item>
          <Form.Item name="citizenContact" hidden rules={[{ required: true, message: 'Select a resident account' }]}><Input /></Form.Item>
          <Form.Item name="citizenEmail" hidden><Input /></Form.Item>
          <Form.Item name="citizenBarangay" hidden><Input /></Form.Item>
          <Form.Item name="citizenPurok" hidden><Input /></Form.Item>
          <Form.Item name="citizenStreet" hidden><Input /></Form.Item>
          <Form.Item name="citizenAddress" hidden rules={[{ required: true, message: 'Select a resident account' }]}><Input /></Form.Item>
        </>
      ),
    },
    {
      title: 'Blotter Details',
      content: (
        <>
          <Form.Item
            name="title"
            label="Blotter Title"
            rules={[{ required: true, message: 'Please enter blotter title' }]}
          >
            <Input placeholder="Enter brief blotter title" />
          </Form.Item>
          <Form.Item
            name="category"
            label="Category"
            rules={[{ required: true, message: 'Please select category' }]}
          >
            <Select
              placeholder="Select blotter category"
              onChange={() => form.setFieldsValue({ subCategory: undefined })}
            >
              {complaintTypes.map(type => (
                <Select.Option key={type} value={type}>{type}</Select.Option>
              ))}
            </Select>
          </Form.Item>
          {selectedCategory ? (
            <Form.Item
              name="subCategory"
              label="Subcategory"
              rules={[{ required: true, message: 'Please select a subcategory' }]}
            >
              <Select placeholder="Select blotter subcategory">
                {(categorySubcategories[selectedCategory] || []).map((subCategory) => (
                  <Select.Option key={subCategory} value={subCategory}>{subCategory}</Select.Option>
                ))}
              </Select>
            </Form.Item>
          ) : null}
          <Form.Item
            name="incidentDate"
            label="Incident Date (If required)"
          >
            <DatePicker
              style={{ width: '100%' }}
              format="YYYY-MM-DD"
              placeholder="Select incident date"
            />
          </Form.Item>
          <Form.Item
            name="location"
            label="Location (Place of Incident)"
            rules={[{ required: true, message: 'Please enter the place of incident' }]}
          >
            <Input placeholder="Enter the place of incident" />
          </Form.Item>
          <Form.Item
            name="description"
            label={(
              <div>
                <div>Chronological Narrative</div>
                <Text type="secondary" style={{ display: 'block', fontWeight: 400, lineHeight: '20px', whiteSpace: 'normal' }}>
                  Please provide as much information as you can provide such as Who was involved, What happened, Why and Witnesses (if any).
                </Text>
              </div>
            )}
            rules={[{ required: true, message: 'Please enter description' }]}
          >
            <TextArea 
              rows={4} 
              placeholder="Provide detailed description of the blotter"
              showCount
            />
          </Form.Item>
        </>
      ),
    },
    {
      title: 'Evidence & Location',
      content: (
        <>
          <Form.Item
            label="Evidence (Photos/Videos)"
          >
            <Upload
              beforeUpload={() => false}
              accept="image/*,video/*"
              fileList={fileList}
              onChange={handleUploadChange}
              maxCount={5}
              multiple
              showUploadList={true}
            >
              <Button icon={<UploadOutlined />}>Upload Photo or Video</Button>
            </Upload>
          </Form.Item>
        </>
      ),
    },
    {
      title: 'Mediation',
      content: (
        <>
          <Form.Item
            name="filingAgainstSomeone"
            label="Are you filing this blotter against someone?"
            rules={[{ required: true, message: 'Please select Yes or No' }]}
          >
            <Select
              placeholder="Select Yes or No"
              onChange={(value) => {
                const resetDefendantValues = {
                  filingPurpose: undefined,
                  mediationNotes: '',
                  manualDefendantEntry: false,
                  defendantIdentityUnknown: false,
                  defendantFirstName: undefined,
                  defendantLastName: undefined,
                  defendantAddress: undefined,
                  defendantPhoneNumber: undefined,
                  defendantRelationship: undefined,
                  defendantIdentificationDescription: undefined
                };
                form.setFieldsValue(resetDefendantValues);
                setSelectedDefendant(null);
                setMediationDate(null);
                setMediationTime(null);
                setScheduledMediationNumber(null);
                persistDraft({
                  ...resetDefendantValues,
                  selectedDefendant: null,
                  mediationDate: null,
                  mediationTime: null,
                  scheduledMediationNumber: null
                });
                if (value === 'no') {
                  clearDefendantSearchResults();
                  setDefendantSearchFirstName('');
                  setDefendantSearchLastName('');
                  setDefendantSearchPhone('');
                  setDefendantSearchEmail('');
                }
              }}
            >
              <Select.Option value="yes">Yes</Select.Option>
              <Select.Option value="no">No</Select.Option>
            </Select>
          </Form.Item>

          {filingAgainstSomeone === 'yes' && (
            <>
              <Divider>Defendant Information</Divider>
              
              {selectedDefendant ? (
                <Card 
                  style={{ marginBottom: 16, backgroundColor: '#f6ffed', borderColor: '#b7eb8f' }}
                  title={
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <CheckOutlined style={{ color: '#52c41a' }} />
                      <Text strong>Defendant Selected</Text>
                    </div>
                  }
                >
                  <Row gutter={16}>
                    <Col span={12}>
                      <Text strong>Name: </Text>
                      <Text>{selectedDefendant.firstName} {selectedDefendant.middleName} {selectedDefendant.lastName}<VerifiedBadge user={selectedDefendant} /></Text>
                    </Col>
                    <Col span={12}>
                      <Text strong>Phone: </Text>
                      <Text>{selectedDefendant.phoneNumber}</Text>
                    </Col>
                  </Row>
                  <Row gutter={16} style={{ marginTop: 8 }}>
                    <Col span={12}>
                      <Text strong>Email: </Text>
                      <Text>{selectedDefendant.email}</Text>
                    </Col>
                    <Col span={12}>
                      <Button 
                        size="small" 
                        onClick={() => {
                          clearDefendantSearchResults();
                          setSelectedDefendant(null);
                          setDefendantSearchFirstName('');
                          setDefendantSearchLastName('');
                          setDefendantSearchPhone('');
                          setDefendantSearchEmail('');
                        }}
                      >
                        Clear Selection
                      </Button>
                    </Col>
                  </Row>
                </Card>
              ) : manualDefendantEntry ? (
                <Card
                  style={{ marginBottom: 16, backgroundColor: '#f6ffed', borderColor: '#b7eb8f' }}
                  title={<Text>Enter Defendant Information</Text>}
                  extra={(
                    <Button htmlType="button" size="small" onClick={handleReturnToDefendantSearch}>
                      Search for an account instead
                    </Button>
                  )}
                >
                  <Form.Item name="manualDefendantEntry" valuePropName="checked" hidden>
                    <Checkbox />
                  </Form.Item>
                  <Form.Item name="defendantIdentityUnknown" valuePropName="checked" hidden>
                    <Checkbox />
                  </Form.Item>
                  <Row gutter={[16, 0]}>
                    <Col xs={24} sm={12}>
                      <Form.Item
                        name="defendantFirstName"
                        label={`First Name${defendantIdentityUnknown ? ' (if known)' : ''}`}
                        rules={defendantIdentityUnknown ? [] : [{ required: true, whitespace: true, message: 'Enter the defendant’s first name' }]}
                      >
                        <Input placeholder="Enter first name" maxLength={100} />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                      <Form.Item
                        name="defendantLastName"
                        label={`Last Name${defendantIdentityUnknown ? ' (if known)' : ''}`}
                        rules={defendantIdentityUnknown ? [] : [{ required: true, whitespace: true, message: 'Enter the defendant’s last name' }]}
                      >
                        <Input placeholder="Enter last name" maxLength={100} />
                      </Form.Item>
                    </Col>
                    <Col span={24}>
                      <Form.Item
                        name="defendantAddress"
                        label={`Address${defendantIdentityUnknown ? ' (if known)' : ''}`}
                        rules={defendantIdentityUnknown ? [] : [{ required: true, whitespace: true, message: 'Enter the defendant’s address' }]}
                      >
                        <Input.TextArea rows={2} placeholder="Enter address" maxLength={500} />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                      <Form.Item
                        name="defendantPhoneNumber"
                        label="Contact Number (optional)"
                      >
                        <Input type="tel" placeholder="Enter contact number" maxLength={40} />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={12}>
                      <Form.Item
                        name="defendantRelationship"
                        label={`Relationship${defendantIdentityUnknown ? ' (if known)' : ''}`}
                        rules={defendantIdentityUnknown ? [] : [{ required: true, whitespace: true, message: 'Enter the relationship to the defendant' }]}
                      >
                        <Input placeholder="Describe the relationship" maxLength={150} />
                      </Form.Item>
                    </Col>
                    <Col span={24}>
                      <Form.Item>
                        <Checkbox
                          checked={defendantIdentityUnknown}
                          onChange={(event) => {
                            const isUnknown = event.target.checked;
                            const filingPurposeValue = form.getFieldValue('filingPurpose');
                            const nextFilingPurpose = isUnknown
                              ? 'record'
                              : filingPurposeValue === 'record' ? undefined : filingPurposeValue;
                            const clearedSchedule = {
                              mediationDate: null,
                              mediationTime: null,
                              scheduledMediationNumber: null
                            };

                            form.setFieldsValue({
                              defendantIdentityUnknown: isUnknown,
                              filingPurpose: nextFilingPurpose
                            });
                            setMediationDate(null);
                            setMediationTime(null);
                            setScheduledMediationNumber(null);
                            persistDraft({
                              defendantIdentityUnknown: isUnknown,
                              filingPurpose: nextFilingPurpose,
                              ...clearedSchedule
                            });
                          }}
                        >
                          Defendant identification is unknown
                        </Checkbox>
                      </Form.Item>
                    </Col>
                    {defendantIdentityUnknown && (
                      <>
                        <Col span={24}>
                          <Alert
                            type="warning"
                            showIcon
                            message={'If Defendant Identification is unknown, please record identifying descriptions such as physical appearance, clothing, distinguishing marks/tattoos, or vehicle plate number or any other helpful information captured. Then log it strictly "For Record Purposes / Police Referral" rather than KP mediation.'}
                            style={{ marginBottom: 16 }}
                          />
                        </Col>
                        <Col span={24}>
                          <Form.Item
                            name="defendantIdentificationDescription"
                            label="Identifying Description"
                            rules={[{ required: true, whitespace: true, message: 'Record identifying details that may help identify the defendant' }]}
                          >
                            <Input.TextArea
                              rows={4}
                              maxLength={2000}
                              showCount
                              placeholder="Describe physical appearance, clothing, distinguishing marks/tattoos, vehicle plate number, or other helpful information"
                            />
                          </Form.Item>
                        </Col>
                      </>
                    )}
                  </Row>
                </Card>
              ) : (
                <Card 
                  style={{ marginBottom: 16, backgroundColor: '#fffbe6', borderColor: '#ffe58f' }}
                  title={<Text>Search for Defendant</Text>}
                >
                  <Row gutter={[16, 12]} style={{ marginBottom: 12 }}>
                    <Col xs={24} sm={12}>
                      <Input
                        placeholder="Enter first name"
                        value={defendantSearchFirstName}
                        onChange={(e) => {
                          setDefendantSearchFirstName(e.target.value);
                          clearDefendantSearchResults();
                        }}
                        onPressEnter={handleDefendantSearch}
                      />
                    </Col>
                    <Col xs={24} sm={12}>
                      <Input
                        placeholder="Enter last name"
                        value={defendantSearchLastName}
                        onChange={(e) => {
                          setDefendantSearchLastName(e.target.value);
                          clearDefendantSearchResults();
                        }}
                        onPressEnter={handleDefendantSearch}
                      />
                    </Col>
                    <Col xs={24} sm={12}>
                      <Input
                        placeholder="Enter phone number"
                        value={defendantSearchPhone}
                        onChange={(e) => {
                          setDefendantSearchPhone(e.target.value);
                          clearDefendantSearchResults();
                        }}
                        onPressEnter={handleDefendantSearch}
                      />
                    </Col>
                    <Col xs={24} sm={12}>
                      <Input
                        placeholder="Enter email"
                        type="email"
                        value={defendantSearchEmail}
                        onChange={(e) => {
                          setDefendantSearchEmail(e.target.value);
                          clearDefendantSearchResults();
                        }}
                        onPressEnter={handleDefendantSearch}
                      />
                    </Col>
                    <Col xs={24} sm={12}>
                      <Input
                        placeholder="Enter phone number"
                        value={defendantSearchPhone}
                        onChange={(e) => setDefendantSearchPhone(e.target.value)}
                        onPressEnter={handleDefendantSearch}
                      />
                    </Col>
                    <Col xs={24} sm={12}>
                      <Input
                        placeholder="Enter email"
                        type="email"
                        value={defendantSearchEmail}
                        onChange={(e) => setDefendantSearchEmail(e.target.value)}
                        onPressEnter={handleDefendantSearch}
                      />
                    </Col>
                  </Row>
                  <Button 
                    type="primary" 
                    onClick={handleDefendantSearch} 
                    loading={defendantSearchLoading}
                    icon={<SearchOutlined />}
                    block
                  >
                    Search Defendant
                  </Button>
                  
                  {defendantSearchResults.length > 0 && (
                    <div style={{ marginTop: 16 }}>
                      <Text strong>Found {defendantSearchResults.length} matching account{defendantSearchResults.length === 1 ? '' : 's'}:</Text>
                      <div style={{ marginTop: 8, maxHeight: 360, overflowY: 'auto' }}>
                      {defendantSearchResults.map(user => (
                        <Card key={user._id} size="small" style={{ marginBottom: 8 }}>
                          <Row gutter={[12, 12]} align="middle">
                            <Col xs={24} md={18}>
                              <Space align="start">
                                <Avatar src={resolveApiAssetUrl(user.profilePicture)} icon={<UserOutlined />} />
                                <div>
                                  <Text strong>{formatAccountName(user)} <VerifiedBadge user={user} /></Text>
                                  <div><Text type="secondary">Address: {formatAccountAddress(user.address)}</Text></div>
                                  <div><Text type="secondary">Email: {user.email || 'Not provided'}</Text></div>
                                  <div><Text type="secondary">Phone: {user.phoneNumber || 'Not provided'}</Text></div>
                                </div>
                              </Space>
                            </Col>
                            <Col xs={24} md={6}>
                              <Button type="primary" block onClick={() => handleSelectDefendant(user)}>
                                Select Defendant
                              </Button>
                            </Col>
                          </Row>
                        </Card>
                      ))}
                      </div>
                    </div>
                  )}
                  
                  {defendantSearchPerformed && defendantSearchResults.length === 0 && !defendantSearchLoading && (
                    <div style={{ marginTop: 16, textAlign: 'center' }}>
                      <Empty 
                        description="No users found" 
                        style={{ marginTop: 16 }}
                      />
                    </div>
                  )}
                  <Divider plain>Or</Divider>
                  <Button htmlType="button" block onClick={handleEnterManualDefendant}>
                    No account found? Enter Defendant Information manually
                  </Button>
                </Card>
              )}
            </>
          )}

          {(filingAgainstSomeone === 'no' || (filingAgainstSomeone === 'yes' && (selectedDefendant || manualDefendantEntry))) && (
            <>
              <Form.Item
                name="filingPurpose"
                label="Are you filing this blotter for Record Purposes Only or for KP Mediation/Conciliation?"
                rules={[{ required: true, message: 'Please select a filing purpose' }]}
              >
                <Select
                  placeholder="Select filing purpose"
                  disabled={defendantIdentityUnknown}
                  onChange={(value) => {
                    if (value !== 'kp') {
                      setMediationDate(null);
                      setMediationTime(null);
                      setScheduledMediationNumber(null);
                      form.setFieldsValue({ mediationNotes: '' });
                      persistDraft({
                        mediationDate: null,
                        mediationTime: null,
                        scheduledMediationNumber: null
                      });
                    }
                  }}
                >
                  <Select.Option value="record">For Record Purposes / Police Referral</Select.Option>
                  <Select.Option value="kp" disabled={defendantIdentityUnknown}>KP Mediation/Conciliation</Select.Option>
                </Select>
              </Form.Item>

              {filingPurpose === 'kp' ? (
                <>
                  <Form.Item label="Which mediation schedule is being set for this blotter?" required>
                    <InputNumber
                      value={scheduledMediationNumber}
                      min={1}
                      precision={0}
                      step={1}
                      placeholder="Enter mediation number"
                      onChange={(value) => {
                        setScheduledMediationNumber(value);
                        persistDraft({ scheduledMediationNumber: value });
                      }}
                      style={{ width: '100%' }}
                    />
                  </Form.Item>
                  <Form.Item label="Schedule Mediation Date" required>
                    <Card loading={scheduleLoading} bodyStyle={{ padding: 12 }}>
                      <Calendar
                        fullscreen={false}
                        value={scheduleMonth}
                        onPanelChange={(date) => setScheduleMonth(date)}
                        onSelect={(date) => {
                          const selectedDate = date.startOf('day');
                          setMediationDate(selectedDate);
                          setScheduleMonth(date);
                          setMediationTime(null);
                          persistDraft({
                            mediationDate: selectedDate.format('YYYY-MM-DD'),
                            mediationTime: null
                          });
                        }}
                        disabledDate={(date) => (
                          Boolean(scheduleError)
                          || date.format('YYYY-MM-DD') < dayjs().format('YYYY-MM-DD')
                          || (bookedMediationSlotsByDate.get(date.format('YYYY-MM-DD'))?.size || 0) >= MEDIATION_SLOTS.length
                        )}
                        cellRender={(date, info) => {
                          if (info.type !== 'date') {
                            return info.originNode;
                          }

                          const bookedSlots = bookedMediationSlotsByDate.get(date.format('YYYY-MM-DD')) || new Set();
                          return (
                            <div style={{ display: 'flex', justifyContent: 'center', gap: 2 }}>
                              {MEDIATION_SLOTS.filter((slot) => bookedSlots.has(slot)).map((slot) => (
                                <div
                                  key={slot}
                                  title={`${MEDIATION_SLOT_LABELS[slot]} mediation time is reserved`}
                                  style={{
                                    color: '#8c8c8c',
                                    backgroundColor: '#f0f0f0',
                                    borderRadius: 3,
                                    fontSize: 9,
                                    lineHeight: '14px',
                                    padding: '0 3px'
                                  }}
                                >
                                  {MEDIATION_SLOT_LABELS[slot]}
                                </div>
                              ))}
                            </div>
                          );
                        }}
                      />
                    </Card>
                  </Form.Item>
                  <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 16 }}>
                    Gray time labels are already reserved. Dates with both mediation slots booked are unavailable.
                  </Text>
                  {scheduleError && (
                    <Alert type="error" showIcon message={scheduleError} style={{ marginBottom: 16 }} />
                  )}
                  <Form.Item label="Mediation Time" required>
                    <Radio.Group
                      value={mediationTime?.format('HH:mm')}
                      disabled={!mediationDate || scheduleLoading || !!scheduleError}
                      onChange={(event) => {
                        const selectedSlot = event.target.value;
                        const selectedTime = dayjs(`2000-01-01T${selectedSlot}:00`);
                        setMediationTime(selectedTime);
                        persistDraft({ mediationTime: selectedSlot });
                      }}
                    >
                      <Radio.Button value="09:00" disabled={selectedDateBookedSlots.has('09:00')}>
                        9:00 AM
                      </Radio.Button>
                      <Radio.Button value="13:00" disabled={selectedDateBookedSlots.has('13:00')}>
                        1:00 PM
                      </Radio.Button>
                    </Radio.Group>
                  </Form.Item>
                  {mediationDate && selectedDateBookedSlots.size >= MEDIATION_SLOTS.length && (
                    <Alert
                      type="warning"
                      showIcon
                      message="Both mediation slots are already booked for this date. Please choose another date."
                    />
                  )}
                  <Form.Item name="mediationNotes" label="Mediation Notes">
                    <TextArea rows={4} placeholder="Enter any notes for mediation (optional)" />
                  </Form.Item>
                  <Card style={{ textAlign: 'center', backgroundColor: '#f0f2f5' }}>
                    <Text type="secondary">Summon generation is available after successful blotter submission.</Text>
                  </Card>
                </>
              ) : null}

              {filingPurpose === 'record' ? (
                <Card style={{ textAlign: 'center', backgroundColor: '#f0f2f5' }}>
                  <Text type="secondary">This blotter will be filed for record purposes only.</Text>
                </Card>
              ) : null}
            </>
          )}
        </>
      ),
    },
    {
      title: 'Review & Submit',
      content: (
        <Form.Item noStyle shouldUpdate>
          {() => {
            const values = {
              ...draftFormValues,
              ...form.getFieldsValue(true)
            };
            const selectedTemplate = getSelectedTemplate();
            const manualDefendantName = [
              values.defendantFirstName,
              values.defendantLastName
            ].filter(Boolean).join(' ').trim();
            const reviewDefendantName = selectedDefendant
              ? `${selectedDefendant.firstName} ${selectedDefendant.lastName}`
              : values.manualDefendantEntry
                ? manualDefendantName || 'Unknown Defendant'
                : 'N/A';

            return (
              <div>
                {submissionComplete ? (
                  <div style={{ padding: '24px 0' }}>
                    <Result
                      status="success"
                      title="Blotter Submitted Successfully"
                      subTitle={`Case ID: ${submittedCaseNumber || 'N/A'}`}
                    />
                    <div style={{ display: 'flex', justifyContent: 'center', gap: 12, marginTop: 8, flexWrap: 'wrap' }}>
                      <Button
                        type="primary"
                        onClick={openSubpoenaGenerationPage}
                      >
                        Generate Summon
                      </Button>
                      <Button onClick={handleClearFilledFields}>
                        Home
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                <Title level={4}>Review Blotter Details</Title>
                <Text type="secondary">Review the summary below before submitting. After successful submission, you can generate letters from the next page.</Text>

                <Row gutter={[16, 16]} style={{ marginTop: 20 }}>
                  <Col xs={24} md={12}>
                    <Card size="small" title="Resident Information">
                      <p>
                        <Text strong>Name:</Text> {values.citizenName || 'N/A'}
                        <VerifiedBadge user={selectedCitizen} />
                      </p>
                      <p><Text strong>Contact:</Text> {values.citizenContact || 'N/A'}</p>
                      <p><Text strong>Email:</Text> {values.citizenEmail || 'N/A'}</p>
                      <p><Text strong>Address:</Text> {values.citizenAddress || 'N/A'}</p>
                    </Card>
                  </Col>

                  <Col xs={24} md={12}>
                            <Card size="small" title="Blotter Details">
                              <p><Text strong>Subject:</Text> {values.title || 'N/A'}</p>
                      <p><Text strong>Category:</Text> {values.category || 'N/A'}</p>
                      <p><Text strong>Subcategory:</Text> {values.subCategory || 'N/A'}</p>
                      <p><Text strong>Location:</Text> {values.location || 'N/A'}</p>
                      <p><Text strong>Incident Date:</Text> {values.incidentDate ? values.incidentDate.format('MMMM DD, YYYY') : 'N/A'}</p>
                      <p><Text strong>Chronological Narrative:</Text></p>
                      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {values.description || 'N/A'}
                      </div>
                    </Card>
                  </Col>

                  <Col xs={24} md={12}>
                    <Card size="small" title="Mediation Details">
                      <p><Text strong>Filing against someone:</Text> {values.filingAgainstSomeone === 'yes' ? 'Yes' : 'No'}</p>
                      <p><Text strong>Filing purpose:</Text> {values.filingPurpose === 'kp' ? 'KP Mediation/Conciliation' : values.filingPurpose === 'record' ? 'For Record Purposes / Police Referral' : 'N/A'}</p>
                      <p>
                        <Text strong>Defendant:</Text> {reviewDefendantName}
                        <VerifiedBadge user={selectedDefendant} />
                      </p>
                      {values.manualDefendantEntry && (
                        <>
                          <p><Text strong>Address:</Text> {values.defendantAddress || 'N/A'}</p>
                          <p><Text strong>Contact number:</Text> {values.defendantPhoneNumber || 'N/A'}</p>
                          <p><Text strong>Relationship:</Text> {values.defendantRelationship || 'N/A'}</p>
                          {values.defendantIdentityUnknown && (
                            <p><Text strong>Identifying description:</Text> {values.defendantIdentificationDescription || 'N/A'}</p>
                          )}
                        </>
                      )}
                      <p><Text strong>Mediation schedule:</Text> {values.filingPurpose === 'kp' && scheduledMediationNumber ? getMediationNumberLabel(scheduledMediationNumber) : 'N/A'}</p>
                      <p><Text strong>Scheduled mediation:</Text> {values.filingPurpose === 'kp' && mediationDate ? `${mediationDate.format('MMMM DD, YYYY')} at ${mediationTime ? mediationTime.format('h:mm A') : 'N/A'}` : 'N/A'}</p>
                      <p><Text strong>Notes:</Text> {values.filingPurpose === 'kp' ? values.mediationNotes || 'N/A' : 'N/A'}</p>
                    </Card>
                  </Col>

                </Row>

                <Card size="small" title="Certification and eSignature" style={{ marginTop: 16 }}>
                  <Text style={{ display: 'block', marginBottom: 8, color: '#cf1322', fontWeight: 600 }}>
                    This part is for Complainant/Resident submitting the blotter. Please ensure that the complainant/resident submitting the blotter reads and fully understands the following statement before signing and submitting
                  </Text>
                  <Form.Item
                    name="certificationAcknowledged"
                    valuePropName="checked"
                    rules={[{
                      validator: (_, acknowledged) => acknowledged
                        ? Promise.resolve()
                        : Promise.reject(new Error('Please acknowledge the certification before submitting.'))
                    }]}
                  >
                    <Checkbox>{CERTIFICATION_TEXT}</Checkbox>
                  </Form.Item>
                  <Form.Item
                    name="eSignature"
                    label="Resident eSignature"
                    rules={[{
                      validator: (_, signature) => typeof signature === 'string'
                        && signature.startsWith(SIGNATURE_PREFIX)
                        && signature.length <= 50000
                        ? Promise.resolve()
                        : Promise.reject(new Error('Please provide a valid signature before submitting.'))
                    }]}
                  >
                    <SignaturePad />
                  </Form.Item>
                  <Text style={{ display: 'block', marginBottom: 8, color: '#cf1322', fontWeight: 600 }}>
                    This part is for Barangay Secretary
                  </Text>
                  <Form.Item
                    name="adminCertificationAcknowledged"
                    valuePropName="checked"
                    rules={[{
                      validator: (_, acknowledged) => acknowledged
                        ? Promise.resolve()
                        : Promise.reject(new Error('Please acknowledge the Admin certification before submitting.'))
                    }]}
                  >
                    <Checkbox>{ADMIN_CERTIFICATION_TEXT}</Checkbox>
                  </Form.Item>
                </Card>

                {fileList.length > 0 && (
                  <Card size="small" title="Attachments Preview" style={{ marginTop: 16 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12 }}>
                      {fileList.map((fileItem, index) => {
                        const previewUrl = getFilePreviewUrl(fileItem);
                        const isVideo = isVideoFile(fileItem);

                        return (
                          <Card key={fileItem.uid || fileItem.name || index} size="small" bodyStyle={{ padding: 8 }}>
                            {previewUrl ? (
                              isVideo ? (
                                <video
                                  src={previewUrl}
                                  controls
                                  style={{ width: '100%', maxHeight: 120, objectFit: 'cover', borderRadius: 6 }}
                                />
                              ) : (
                                <img
                                  src={previewUrl}
                                  alt={fileItem.name || `attachment-${index + 1}`}
                                  style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 6 }}
                                />
                              )
                            ) : (
                              <div style={{ width: '100%', height: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f5f5f5', borderRadius: 6 }}>
                                <Text type="secondary">No preview</Text>
                              </div>
                            )}
                            <div style={{ marginTop: 8 }}>
                              <Text style={{ fontSize: 12 }} ellipsis={{ tooltip: fileItem.name || fileItem.filename || 'Attachment' }}>
                                {fileItem.name || fileItem.filename || `Attachment ${index + 1}`}
                              </Text>
                              <br />
                              <Tag color={isVideo ? 'purple' : 'cyan'} style={{ marginTop: 4 }}>
                                {isVideo ? 'Video' : 'Photo'}
                              </Tag>
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  </Card>
                )}


                  </>
                )}
              </div>
            );
          }}
        </Form.Item>
      ),
    },
    {
      title: 'Generate Letter',
      content: (
        <>
        <Form.Item noStyle shouldUpdate>
          {() => {
            const generationValues = getSubmittedGenerationValues();
            const currentSubject = form.getFieldValue('subpoenaSubject') || '';
            const currentBody = form.getFieldValue('subpoenaBody') || '';
            const defendantEmail = submittedDefendantEmail || submittedBlotterValues?.defendantEmail || '';

            const applyTemplateForGeneration = () => {
              const selectedTemplate = getSelectedTemplate();
              const subject = applyTokens(selectedTemplate?.subject || 'Summon Notice - {{caseNumber}}', generationValues, selectedTemplate);
              const body = selectedTemplateId === 'default'
                ? buildDefaultSubpoenaBody(generationValues)
                : applyTokens(selectedTemplate?.body || '', generationValues, selectedTemplate);

              form.setFieldsValue({
                subpoenaSubject: subject,
                subpoenaBody: body
              });

              message.success(`Template applied: ${selectedTemplate?.name || 'Default Template'}`);
            };

            return (
              <div>
                <Title level={4}>Generate Summon to Defendant</Title>
                <Text type="secondary">Choose a template, edit the content if needed, then print or send the generated summon letter.</Text>

                <Card size="small" style={{ marginTop: 16, marginBottom: 16 }}>
                  <Row gutter={16}>
                    <Col xs={24} md={8}>
                      <Text strong>Case Number:</Text>
                      <br />
                      <Tag color="purple">{submittedCaseNumber || 'N/A'}</Tag>
                    </Col>
                    <Col xs={24} md={8}>
                      <Text strong>Complainant:</Text>
                      <br />
                      <Text>{generationValues.citizenName || 'N/A'}</Text>
                    </Col>
                    <Col xs={24} md={8}>
                      <Text strong>Defendant:</Text>
                      <br />
                      <Text>{submittedDefendantName || 'N/A'}</Text>
                      <br />
                      <Text type="secondary">{submittedDefendantEmail || 'No email available'}</Text>
                    </Col>
                  </Row>
                </Card>

                <Form.Item label="Template">
                  <Row gutter={12}>
                    <Col xs={24} md={10}>
                      <Select
                        value={selectedTemplateId}
                        onChange={applyTemplateAndPersist}
                        options={[
                          { value: 'default', label: 'Default Template' },
                          ...subpoenaTemplates.map((template) => ({
                            value: template.id,
                            label: template.name
                          }))
                        ]}
                      />
                    </Col>
                    <Col>
                      <Button onClick={() => loadTemplateIntoEditor(selectedTemplateId)}>Load Template</Button>
                    </Col>
                    <Col>
                      <Button
                        onClick={() => {
                          setTemplateModalVisible(true);
                          openNewTemplateEditor();
                        }}
                      >
                        Manage Templates
                      </Button>
                    </Col>
                  </Row>
                </Form.Item>

                <Form.Item
                  name="subpoenaSubject"
                  label="Letter Subject"
                  rules={[{ required: true, message: 'Please enter letter subject' }]}
                >
                  <Input placeholder="Summon Notice - Case" />
                </Form.Item>

                <Form.Item
                  label="Letter Content"
                >
                  <div
                    className="signature-overlay-canvas signature-overlay-editor summon-signature-editor"
                    onPointerDownCapture={handleGenerationSignaturePointerDown}
                    onPointerMoveCapture={handleGenerationSignaturePointerMove}
                    onPointerUpCapture={finishGenerationSignatureDrag}
                    onPointerCancelCapture={finishGenerationSignatureDrag}
                    style={{ border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'visible' }}
                  >
                    <div style={{ borderBottom: '1px solid #d9d9d9', background: '#fafafa' }}>
                      <ReactQuill
                        ref={generationEditorRef}
                        theme="snow"
                        value={currentBody}
                        onChange={(content) => {
                          form.setFieldsValue({ subpoenaBody: content });
                          persistDraft({ subpoenaBody: content });
                        }}
                        modules={generationEditorModules}
                        formats={RICH_TEXT_FORMATS}
                        style={{ minHeight: 280, background: '#fff' }}
                      />
                    </div>
                  </div>
                </Form.Item>

                <Row gutter={12} style={{ marginBottom: 16 }}>
                  <Col>
                    <Button type="primary" onClick={handlePrintSubpoena} disabled={!currentSubject || !currentBody}>
                      Print Letter
                    </Button>
                  </Col>
                  <Col>
                    <Button
                      onClick={handleSendSubpoenaEmail}
                      loading={sendingSubpoenaEmail}
                      disabled={!submittedCaseNumber}
                    >
                      Send to Defendant Email
                    </Button>
                  </Col>
                  <Col>
                    <Button onClick={handleClearFilledFields}>
                      Home
                    </Button>
                  </Col>
                </Row>
              </div>
            );
          }}
        </Form.Item>
        </>
      ),
    },
  ];

  const stepFields = [
    ['citizenName', 'citizenContact', 'citizenAddress'],
    ['title', 'category', 'subCategory', 'incidentDate', 'location', 'description'],
    [],
    [],
    [],
    [],
  ];

  const validateMediationStep = () => {
    const filingAgainst = form.getFieldValue('filingAgainstSomeone');
    const filingPurposeValue = form.getFieldValue('filingPurpose');
    const manualDefendant = form.getFieldValue('manualDefendantEntry') === true;
    const identityUnknown = form.getFieldValue('defendantIdentityUnknown') === true;
    if (filingAgainst !== 'yes' && filingAgainst !== 'no') {
      message.warning('Please select whether you are filing this blotter against someone.');
      return false;
    }
    if (filingAgainst === 'yes' && !selectedDefendant && !manualDefendant) {
      message.warning('Search for a defendant account or enter the defendant information manually.');
      return false;
    }
    if (manualDefendant) {
      const manualValues = form.getFieldsValue([
        'defendantFirstName',
        'defendantLastName',
        'defendantAddress',
        'defendantPhoneNumber',
        'defendantRelationship',
        'defendantIdentificationDescription'
      ]);
      if (identityUnknown) {
        if (!manualValues.defendantIdentificationDescription?.trim()) {
          message.warning('Record identifying details for the unknown defendant.');
          return false;
        }
        if (filingPurposeValue === 'kp') {
          message.warning('An unidentified defendant must be logged for record purposes or police referral, not KP mediation.');
          return false;
        }
      } else if ([
        manualValues.defendantFirstName,
        manualValues.defendantLastName,
        manualValues.defendantAddress,
        manualValues.defendantRelationship
      ].some((value) => !value?.trim())) {
        message.warning('Complete the defendant’s first name, last name, address, and relationship.');
        return false;
      }
    }
    if (filingPurposeValue !== 'record' && filingPurposeValue !== 'kp') {
      message.warning('Please select Record Purposes Only or KP Mediation/Conciliation.');
      return false;
    }
    if (filingPurposeValue === 'kp' && (!scheduledMediationNumber || !mediationDate || !mediationTime)) {
      message.warning('Select a mediation number, date, and available time slot.');
      return false;
    }
    return true;
  };

  const handleNext = async () => {
    if (currentStep === 0 && !selectedCitizen?._id) {
      message.warning('Search for and select a resident account before continuing.');
      return;
    }
    if (currentStep === 3 && !validateMediationStep()) return;

    try {
      await form.validateFields(stepFields[currentStep]);
      setCurrentStep((nextStep) => {
        const updatedStep = nextStep + 1;
        persistDraft({ currentStep: updatedStep });
        return updatedStep;
      });
    } catch (error) {
      // validation failed; stay on current step
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep((previousStep) => {
        const updatedStep = previousStep - 1;
        persistDraft({ currentStep: updatedStep });
        return updatedStep;
      });
    }
  };

  const handleStepChange = async (step) => {
    if (step > currentStep) {
      if (currentStep === 3 && !validateMediationStep()) return;
      try {
        await form.validateFields(stepFields[currentStep]);
      } catch (error) {
        return;
      }
    }

    setCurrentStep(step);
    persistDraft({ currentStep: step });
  };

  return (
    <div className="manual-complaint-container">
      <Card 
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileTextOutlined style={{ color: '#7367ff' }} />
            <Title level={3} style={{ margin: 0 }}>
              Manual Blotter Logging
            </Title>
          </div>
        }
        extra={
          <Popconfirm
            title="Clear all filled fields?"
            description="This will remove the current form entries, selected attachments, and saved draft for this manual blotter."
            okText="Yes, clear"
            cancelText="Cancel"
            onConfirm={handleClearFilledFields}
          >
            <Button danger>
              Clear Fields
            </Button>
          </Popconfirm>
        }
        className="manual-complaint-card"
      >
        <Steps
          current={currentStep}
          size="small"
          onChange={handleStepChange}
        >
          <Step title="Resident Info" icon={<UserOutlined />} />
          <Step title="Blotter Details" icon={<FileTextOutlined />} />
          <Step title="Evidence" icon={<UploadOutlined />} />
          <Step title="Mediation" icon={<TeamOutlined />} />
          <Step title="Review" icon={<EnvironmentOutlined />} />
          {submissionComplete && <Step title="Letter Generation" icon={<FileTextOutlined />} />}
        </Steps>

        <Form
          form={form}
          layout="vertical"
          onFinish={onFinish}
          onValuesChange={(_, allValues) => persistDraft({}, allValues)}
          style={{ marginTop: 24 }}
        >
          {currentStep === 0 && steps[0].content}
          {currentStep === 1 && steps[1].content}
          {currentStep === 2 && steps[2].content}
          {currentStep === 3 && steps[3].content}
          {currentStep === 4 && steps[4].content}
          {currentStep === 5 && steps[5].content}

          <Row justify="space-between" style={{ marginTop: 24 }}>
            <Col>
              {!submissionComplete && currentStep > 0 && (
                <Button onClick={handlePrev} style={{ marginRight: 8 }}>
                  Previous
                </Button>
              )}
            </Col>
            <Col>
              {!submissionComplete && (currentStep === 4 ? (
                <Button type="primary" loading={loading} onClick={() => form.submit()}>
                  Submit Blotter
                </Button>
              ) : currentStep < 4 ? (
                <Button type="primary" onClick={handleNext}>
                  Next
                </Button>
              ) : null)}
            </Col>
          </Row>
        </Form>
      </Card>

      <Modal
        title="Create New Resident Account"
        open={createAccountModalVisible}
        onCancel={() => {
          setCreateAccountModalVisible(false);
          setCreateAccountIdDocumentUrl('');
        }}
        footer={null}
        width={900}
      >
        <Form
          layout="vertical"
          onFinish={handleCreateAccount}
        >
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                label="First Name"
                name="firstName"
                rules={[{ required: true, message: 'Please enter first name' }]}
              >
                <Input placeholder="First name" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="Middle Name"
                name="middleName"
                rules={[{ required: true, message: 'Please enter middle name' }]}
              >
                <Input placeholder="Middle name" />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="Last Name"
                name="lastName"
                rules={[{ required: true, message: 'Please enter last name' }]}
              >
                <Input placeholder="Last name" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Date of Birth" name="dateOfBirth">
                <DatePicker
                  style={{ width: '100%' }}
                  format="YYYY-MM-DD"
                  disabledDate={(date) => date && date.valueOf() > Date.now()}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Occupation" name="occupation">
                <Input maxLength={100} placeholder="Occupation" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                label="Phone Number"
                name="phoneNumber"
                rules={[{ required: true, message: 'Please enter phone number' }]}
              >
                <Input placeholder="Phone number" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Email Address (Optional)"
                name="email"
                rules={[{ type: 'email', message: 'Please enter a valid email' }]}
              >
                <Input placeholder="Email address" />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item label="Attach Valid ID *" required>
            <Space direction="vertical" size={8}>
              <Upload
                showUploadList={false}
                accept="image/*"
                beforeUpload={(file) => {
                  handleCreateAccountIdUpload(file);
                  return false;
                }}
              >
                <Button icon={<UploadOutlined />} loading={createAccountIdUploading}>
                  {createAccountIdDocumentUrl ? 'Replace ID' : 'Upload ID'}
                </Button>
              </Upload>
              {createAccountIdDocumentUrl ? (
                <img
                  src={resolveApiAssetUrl(createAccountIdDocumentUrl)}
                  alt="Resident valid ID preview"
                  style={{ maxWidth: 240, maxHeight: 140, objectFit: 'contain', border: '1px solid #f0f0f0' }}
                />
              ) : <Text type="secondary">A valid ID is required to create this resident account.</Text>}
            </Space>
          </Form.Item>

          <Form.Item
            label="Address - Barangay"
            name="barangay"
            rules={[{ required: true, message: 'Please enter barangay' }]}
          >
            <Input placeholder="Barangay" />
          </Form.Item>

          <Form.Item
            label="Address - Purok"
            name="purok"
            rules={[{ required: true, message: 'Please enter purok' }]}
          >
            <Input placeholder="Purok/Sitio" />
          </Form.Item>

          <Form.Item
            label="Address - Street (Optional)"
            name="street"
          >
            <Input placeholder="Street address" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                label="Password"
                name="password"
                rules={[{ required: true, message: 'Please enter a password' }, { min: 6, message: 'Password must be at least 6 characters' }]}
              >
                <Input.Password placeholder="Password" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                label="Confirm Password"
                name="confirmPassword"
                dependencies={['password']}
                rules={[
                  { required: true, message: 'Please confirm the password' },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue('password') === value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(new Error('Passwords do not match'));
                    },
                  }),
                ]}
              >
                <Input.Password placeholder="Confirm password" />
              </Form.Item>
            </Col>
          </Row>

          <div style={{ marginBottom: 16, padding: 12, backgroundColor: '#fff3cd', border: '1px solid #ffeaa7', borderRadius: 4 }}>
            <Text type="warning" strong>Note:</Text>
            <br />
            <Text type="secondary">Make sure to share the password you created to the user.</Text>
          </div>

          <Form.Item style={{ marginBottom: 0, textAlign: 'right' }}>
            <Button onClick={() => { setCreateAccountModalVisible(false); setCreateAccountIdDocumentUrl(''); }} style={{ marginRight: 8 }}>
              Cancel
            </Button>
            <Button type="primary" htmlType="submit" loading={createAccountLoading}>
              Create Account
            </Button>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
                        title="Manage Summon Templates"
        open={templateModalVisible}
        onCancel={() => {
          setTemplateModalVisible(false);
          resetTemplateEditor();
        }}
        onOk={saveTemplate}
        okText="Save Template"
        width={900}
      >
        <Row gutter={16}>
          <Col xs={24} md={14}>
            <Card size="small" title={editingTemplateId ? 'Edit Template' : 'New Template'}>
              <Form form={templateForm} layout="vertical">
                <Form.Item
                  name="name"
                  label="Template Name"
                  rules={[{ required: true, message: 'Please enter a template name' }]}
                >
                          <Input placeholder="e.g., Barangay Summon with Logo" />
                </Form.Item>

                <Form.Item
                  name="subject"
                  label="Subject Template"
                  rules={[{ required: true, message: 'Please enter a subject template' }]}
                >
                  <Input placeholder="Summon Notice - {{case_title}}" />
                </Form.Item>

                <Form.Item
                  name="body"
                  label="Body Template"
                  rules={[{ required: true, message: 'Please enter a body template' }]}
                >
                  <div style={{ border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}>
                    <ReactQuill
                      ref={templateEditorRef}
                      theme="snow"
                      value={templateForm.getFieldValue('body') || ''}
                      onChange={(content) => {
                        templateForm.setFieldsValue({ body: content });
                      }}
                      modules={templateEditorModules}
                      formats={RICH_TEXT_FORMATS}
                      placeholder="Use placeholders like {{complainant_name}}"
                      style={{ minHeight: 240, background: '#fff' }}
                    />
                  </div>
                </Form.Item>

                <Form.Item label="Barangay Logo (Optional)">
                  <Upload
                    accept="image/*"
                    showUploadList={false}
                    beforeUpload={handleTemplateLogoUpload}
                  >
                    <Button>Upload Logo</Button>
                  </Upload>
                  {templateLogoDataUrl && (
                    <div style={{ marginTop: 8 }}>
                      <img src={templateLogoDataUrl} alt="Template logo preview" style={{ maxHeight: 80 }} />
                    </div>
                  )}
                </Form.Item>

                <Text type="secondary">
                  {'Placeholders: {{case_title}}, {{complainant_name}}, {{defendant_name}}, {{mediation_date}}, {{mediation_time}}, {{venue}}, {{admin_name}}, {{generated_at}}'}
                </Text>
              </Form>
            </Card>
          </Col>

          <Col xs={24} md={10}>
            <Card
              size="small"
              title="Saved Templates"
              extra={<Button size="small" onClick={openNewTemplateEditor}>New</Button>}
            >
              {subpoenaTemplates.length === 0 ? (
                <Empty description="No custom templates yet" />
              ) : (
                subpoenaTemplates.map((template) => (
                  <Card key={template.id} size="small" style={{ marginBottom: 8 }}>
                    <Text strong>{template.name}</Text>
                    <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <Button size="small" onClick={() => openEditTemplateEditor(template)}>Edit</Button>
                      <Button
                        size="small"
                        onClick={() => {
                          applyTemplateAndPersist(template.id);
                        }}
                      >
                        Apply
                      </Button>
                      {!template.isDefault && (
                        <Button
                          size="small"
                          danger
                          onClick={() => {
                            if (selectedTemplateId === template.id) {
                              setSelectedTemplateId('default');
                              persistDraft({ selectedTemplateId: 'default' });
                            }
                            deleteTemplate(template.id);
                          }}
                        >
                          Delete
                        </Button>
                      )}
                    </div>
                  </Card>
                ))
              )}
            </Card>
          </Col>
        </Row>
      </Modal>
    </div>
  );
};

export default ManualComplaint;
