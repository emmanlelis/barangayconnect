import {
    CheckOutlined,
    DeleteOutlined,
    DownloadOutlined,
    EditOutlined,
    EyeOutlined,
    FileTextOutlined,
    FilterOutlined,
    InfoCircleOutlined,
    MailOutlined,
    PrinterOutlined,
    SearchOutlined,
    UserOutlined
} from '@ant-design/icons';
import { Alert, Avatar, Button, Calendar, Card, Checkbox, Col, DatePicker, Divider, Empty, Form, Input, InputNumber, message, Modal, Radio, Row, Select, Space, Spin, Statistic, Table, Tag, Timeline, TimePicker, Typography } from 'antd';
import dayjs from 'dayjs';
import moment from 'moment';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { adminAPI } from '../services/api';
import {
  finishSignatureOverlayDrag,
  moveSignatureOverlayDrag,
  startSignatureOverlayDrag
} from '../utils/signatureOverlay';
import { isDocumentAttachment } from '../utils/attachmentUtils';
import {
    formatDaysSinceFirstMediation,
    getFirstMediationScheduledDate,
    getDaysSinceFirstMediation,
    isPangkatReferralDue
} from '../utils/mediationCounters';
import {
  getBlotterFilingPurposeLabel,
  hasRecordedFilingPurpose,
  isKpMediationBlotter as isKpMediationRecord
} from '../utils/blotterFilingPurpose';
import {
  getBlotterGeneratedDocuments,
  getBlotterSentDocuments,
  getSentDocumentRecipientTypes
} from '../utils/sentDocuments';
import KPFormsInfoButton from './KPFormsInfoButton';
import VerifiedBadge from './VerifiedBadge';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;
const MEDIATION_SLOT_OPTIONS = [
  { value: '09:00', label: '9:00 AM' },
  { value: '13:00', label: '1:00 PM' }
];
const ACTIVE_MEDIATION_STATUSES = new Set(['ongoing', 'ongoing-2nd', 'ongoing-3rd', 'lupon']);
const SUMMON_PAGE_MARGIN = 32;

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

const getMediationWindowBounds = (blotter, mediationNumber) => {
  if (Number(mediationNumber) === 1 || blotter?.status === 'ongoing-no-mediation') {
    return null;
  }

  const firstMediationDate = getFirstMediationScheduledDate(blotter);
  if (!firstMediationDate) {
    return null;
  }

  const start = dayjs(firstMediationDate).startOf('day');
  return start.isValid() ? { start, end: start.add(15, 'day') } : null;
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

const getBlotterAttachments = (...blotters) => {
  for (const blotter of blotters) {
    for (const source of [blotter, blotter?.sourceComplaint]) {
      for (const key of ['attachments', 'evidence', 'images']) {
        const attachments = source?.[key];
        if (Array.isArray(attachments) && attachments.length > 0) {
          return attachments;
        }
      }
    }
  }

  return [];
};

const getBlotterActivityHistory = (blotter) => (
  (Array.isArray(blotter?.activityHistory) ? [...blotter.activityHistory] : [])
    .sort((left, right) => (
      (Date.parse(right.createdAt || '') || 0) - (Date.parse(left.createdAt || '') || 0)
    ))
);

const getBlotterNotesHistory = (blotter) => {
  const history = Array.isArray(blotter?.notesHistory) ? [...blotter.notesHistory] : [];
  const notesHistory = history.length > 0
    ? history
    : typeof blotter?.notes === 'string' && blotter.notes.trim()
      ? [{ content: blotter.notes, savedAt: null }]
      : [];

  return notesHistory.sort((left, right) => (
    (Date.parse(right.savedAt || '') || 0) - (Date.parse(left.savedAt || '') || 0)
  ));
};

const BlotterManagement = ({ filterType = 'all' }) => {
  const subpoenaBodyEditorRef = useRef(null);
  const subpoenaSignatureDragRef = useRef(null);
  const viewSummonBodyEditorRef = useRef(null);
  const viewSummonSignatureDragRef = useRef(null);
  const [blotters, setBlotters] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filteredBlotters, setFilteredBlotters] = useState([]);
  const [searchTextByFilter, setSearchTextByFilter] = useState({});
  const searchText = searchTextByFilter[filterType] || '';
  const setSearchText = useCallback((value) => {
    setSearchTextByFilter((currentSearchText) => ({
      ...currentSearchText,
      [filterType]: value
    }));
  }, [filterType]);
  const [selectedDateRange, setSelectedDateRange] = useState(null);
  const [pangkatBlotterCount, setPangkatBlotterCount] = useState(0);
  const [ongoingBlotterCount, setOngoingBlotterCount] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  const openedBlotterNavigationKeyRef = useRef(null);
  
  // View modal states
  const [viewModalVisible, setViewModalVisible] = useState(false);
  const [viewBlotter, setViewBlotter] = useState(null);
  const [viewSummonSubject, setViewSummonSubject] = useState('');
  const [viewSummonBody, setViewSummonBody] = useState('');
  const [viewSummonRecipientEmail, setViewSummonRecipientEmail] = useState('');
  const [viewSummonSendLoading, setViewSummonSendLoading] = useState(false);
  const [viewSummonGeneratorVisible, setViewSummonGeneratorVisible] = useState(false);
  const [residentDetailsVisible, setResidentDetailsVisible] = useState(false);
  const [residentDetailsLoading, setResidentDetailsLoading] = useState(false);
  const [residentDetailsError, setResidentDetailsError] = useState('');
  const [residentDetailsUser, setResidentDetailsUser] = useState(null);
  const [residentAuthenticatorLinked, setResidentAuthenticatorLinked] = useState(null);
  const residentDetailsRequestIdRef = useRef(0);
  const [resendCertificateDraft, setResendCertificateDraft] = useState(null);
  const [resendCertificateRecipientTypes, setResendCertificateRecipientTypes] = useState([]);
  const [resendCertificateLoading, setResendCertificateLoading] = useState(false);
  const [rescheduleModalVisible, setRescheduleModalVisible] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState(null);
  const [rescheduleTime, setRescheduleTime] = useState(null);
  const [rescheduleLoading, setRescheduleLoading] = useState(false);
  const viewDocuments = [
    ...getBlotterGeneratedDocuments(viewBlotter),
    ...getBlotterSentDocuments(viewBlotter)
  ];
  const savedDocumentBodies = new Set(
    viewDocuments.map((document) => document?.body).filter(Boolean)
  );
  const viewNotesHistory = getBlotterNotesHistory(viewBlotter)
    .filter((note) => {
      const content = String(note?.content || '');
      return !savedDocumentBodies.has(content);
    });
  const viewActivityHistory = getBlotterActivityHistory(viewBlotter);
  const [attachmentPreviewVisible, setAttachmentPreviewVisible] = useState(false);
  const [attachmentPreview, setAttachmentPreview] = useState(null);
  
  // Update modal states
  const [updateModalVisible, setUpdateModalVisible] = useState(false);
  const [selectedBlotter, setSelectedBlotter] = useState(null);
  const [resolutionStatus, setResolutionStatus] = useState(null);
  const [documentation, setDocumentation] = useState('');
  const [mediationDate, setMediationDate] = useState(null);
  const [mediationTime, setMediationTime] = useState(null);
  const [scheduleCalendarDate, setScheduleCalendarDate] = useState(() => dayjs());
  const [scheduledCalendarEvents, setScheduledCalendarEvents] = useState([]);
  const [scheduledCalendarLoading, setScheduledCalendarLoading] = useState(false);
  const [scheduledCalendarError, setScheduledCalendarError] = useState('');
  const [scheduleCalendarRefresh, setScheduleCalendarRefresh] = useState(0);
  const [scheduledMediationNumber, setScheduledMediationNumber] = useState(null);
  const [pangkatMembers, setPangkatMembers] = useState({ member1: '', member2: '', member3: '' });
  const [defendantSearchLoading, setDefendantSearchLoading] = useState(false);
  const [defendantOptions, setDefendantOptions] = useState([]);
  const [defendantSearchQuery, setDefendantSearchQuery] = useState('');
  const [defendantSearchPerformed, setDefendantSearchPerformed] = useState(false);
  const defendantSearchRequestIdRef = useRef(0);
  const [selectedDefendant, setSelectedDefendant] = useState(null);
  const [defendantAccountResolution, setDefendantAccountResolution] = useState(null);
  const [isManualDefendantEntry, setIsManualDefendantEntry] = useState(false);
  const [manualDefendantInfo, setManualDefendantInfo] = useState({
    firstName: '',
    lastName: '',
    address: '',
    phoneNumber: '',
    relationship: ''
  });
  const [subpoenaSubject, setSubpoenaSubject] = useState('');
  const [subpoenaBody, setSubpoenaBody] = useState('');
  const [complainantEmail, setComplainantEmail] = useState('');
  const [defendantEmail, setDefendantEmail] = useState('');
  const [documentEmailRecipients, setDocumentEmailRecipients] = useState([]);
  const [sendDocumentLoading, setSendDocumentLoading] = useState(false);
  const [sendSummonLoading, setSendSummonLoading] = useState(false);
  const [blotterUpdatedForSummonEmail, setBlotterUpdatedForSummonEmail] = useState(false);
  const [updateLoading, setUpdateLoading] = useState(false);
  const [documentTemplates, setDocumentTemplates] = useState({});
  const [selectedLetterTemplate, setSelectedLetterTemplate] = useState('subpoena');
  const documentTemplateOptions = useMemo(() => {
    const templates = Object.values(documentTemplates)
      .filter((template) => template?.key && template.isActive !== false);
    const options = templates.map((template) => ({
      value: template.key,
      label: template.name || template.key
    }));
    ['subpoena', 'certificate_to_file_action'].forEach((templateKey) => {
      if (!Object.prototype.hasOwnProperty.call(documentTemplates, templateKey)) {
        options.push({
          value: templateKey,
          label: templateKey === 'subpoena' ? 'Subpoena Template' : 'Certificate to File Action Template'
        });
      }
    });
    return options;
  }, [documentTemplates]);
  const isSelectedDocumentTemplateAvailable = documentTemplateOptions.some(
    (option) => option.value === selectedLetterTemplate
  );
  const [form] = Form.useForm();
  const selectedMediationWindow = getMediationWindowBounds(selectedBlotter, scheduledMediationNumber);
  const viewMediationWindow = getMediationWindowBounds(viewBlotter, viewBlotter?.scheduledMediationNumber);
  const bookedMediationSlotsByDate = useMemo(() => {
    const slotsByDate = new Map();
    scheduledCalendarEvents
      .filter((event) => (
        ACTIVE_MEDIATION_STATUSES.has(event.status)
        && event.date
        && event._id !== selectedBlotter?._id
        && event.slot
      ))
      .forEach((event) => {
        const dateKey = moment(event.date).format('YYYY-MM-DD');
        const slots = slotsByDate.get(dateKey) || new Set();
        slots.add(event.slot);
        slotsByDate.set(dateKey, slots);
      });
    return slotsByDate;
  }, [scheduledCalendarEvents, selectedBlotter]);
  const selectedMediationDateKey = mediationDate?.format('YYYY-MM-DD');
  const scheduleCalendarMonthKey = scheduleCalendarDate.format('YYYY-MM');
  const selectedBookedMediationSlots = selectedMediationDateKey
    ? bookedMediationSlotsByDate.get(selectedMediationDateKey) || new Set()
    : new Set();

  useEffect(() => {
    loadBlotters();
  }, [filterType]);

  useEffect(() => {
    if (!updateModalVisible) return undefined;

    let isCurrentRequest = true;
    const loadScheduledMediations = async () => {
      setScheduledCalendarLoading(true);
      setScheduledCalendarError('');
      try {
        const [year, month] = scheduleCalendarMonthKey.split('-').map(Number);
        const response = await adminAPI.getScheduledEvents({ month, year });
        if (!response.data?.success || !Array.isArray(response.data.data)) {
          throw new Error(response.data?.message || 'Unexpected response while loading scheduled mediations');
        }
        if (isCurrentRequest) {
          setScheduledCalendarEvents(response.data.data);
        }
      } catch (error) {
        console.error('Failed to load scheduled mediations for the update calendar:', error);
        if (isCurrentRequest) {
          setScheduledCalendarEvents([]);
          setScheduledCalendarError(error.response?.data?.message || 'Unable to load scheduled mediations.');
        }
      } finally {
        if (isCurrentRequest) {
          setScheduledCalendarLoading(false);
        }
      }
    };

    loadScheduledMediations();
    return () => {
      isCurrentRequest = false;
    };
  }, [updateModalVisible, scheduleCalendarMonthKey, scheduleCalendarRefresh]);

  useEffect(() => {
    if (filterType === 'ongoing') {
      loadPangkatBlotterCount();
    } else if (filterType === 'lupon') {
      loadOngoingBlotterCount();
    }
  }, [filterType]);

  useEffect(() => {
    loadDocumentTemplates();
  }, []);

  useEffect(() => {
    filterBlotters();
  }, [filterType, searchText, selectedDateRange, blotters]);

  const loadBlotters = async () => {
    try {
      setLoading(true);
      const response = await adminAPI.getBlotters({ filterType });
      if (response.data.success) {
        const blotterList = response.data.data || [];
        setBlotters(blotterList);
        if (filterType === 'ongoing') {
          setOngoingBlotterCount(blotterList.length);
        } else if (filterType === 'lupon') {
          setPangkatBlotterCount(blotterList.length);
        }
      }
    } catch (error) {
      console.error('Failed to load blotters:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadPangkatBlotterCount = async () => {
    try {
      const response = await adminAPI.getBlotters({ filterType: 'lupon' });
      if (response.data.success) {
        setPangkatBlotterCount((response.data.data || []).length);
      }
    } catch (error) {
      console.error('Failed to load Pangkat Tagapagkasundo blotter count:', error);
    }
  };

  const loadOngoingBlotterCount = async () => {
    try {
      const response = await adminAPI.getBlotters({ filterType: 'ongoing' });
      if (response.data.success) {
        setOngoingBlotterCount((response.data.data || []).length);
      }
    } catch (error) {
      console.error('Failed to load ongoing blotter count:', error);
    }
  };

  const handleTileKeyDown = (event, path) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(path);
    }
  };

  const loadDocumentTemplates = async () => {
    try {
      const response = await adminAPI.getDocumentTemplates();
      if (response.data.success) {
        const templates = response.data.data?.templates || [];
        const templateMap = templates.reduce((acc, item) => {
          acc[item.key] = item;
          return acc;
        }, {});
        setDocumentTemplates(templateMap);
        setSelectedLetterTemplate((currentKey) => {
          const activeTemplates = templates.filter((item) => item.isActive !== false);
          return activeTemplates.some((item) => item.key === currentKey)
            ? currentKey
            : activeTemplates[0]?.key || currentKey;
        });
      }
    } catch (error) {
      console.error('Failed to load document templates:', error);
    }
  };

  const renderTemplate = (template = '', values = {}) => {
    return String(template).replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => {
      const value = values[key];
      return value === undefined || value === null || value === '' ? '' : String(value);
    });
  };

  const handleSummonSignaturePointerDown = (event) => (
    startSignatureOverlayDrag(
      event,
      subpoenaBodyEditorRef,
      subpoenaSignatureDragRef,
      -SUMMON_PAGE_MARGIN
    )
  );
  const handleSummonSignaturePointerMove = (event) => (
    moveSignatureOverlayDrag(event, subpoenaBodyEditorRef, subpoenaSignatureDragRef)
  );
  const finishSummonSignatureDrag = (event) => (
    finishSignatureOverlayDrag(
      event,
      subpoenaBodyEditorRef,
      subpoenaSignatureDragRef,
      setSubpoenaBody
    )
  );
  const handleViewSummonSignaturePointerDown = (event) => (
    startSignatureOverlayDrag(
      event,
      viewSummonBodyEditorRef,
      viewSummonSignatureDragRef,
      -SUMMON_PAGE_MARGIN
    )
  );
  const handleViewSummonSignaturePointerMove = (event) => (
    moveSignatureOverlayDrag(event, viewSummonBodyEditorRef, viewSummonSignatureDragRef)
  );
  const finishViewSummonSignatureDrag = (event) => (
    finishSignatureOverlayDrag(
      event,
      viewSummonBodyEditorRef,
      viewSummonSignatureDragRef,
      setViewSummonBody
    )
  );

  const formatAddress = (address) => {
    if (!address) return '';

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

  const filterBlotters = () => {
    let filtered = blotters;

    if (searchText) {
      filtered = filtered.filter(blotter =>
        blotter.caseNumber?.toLowerCase().includes(searchText.toLowerCase()) ||
        blotter.complainant?.toLowerCase().includes(searchText.toLowerCase()) ||
        blotter.respondent?.toLowerCase().includes(searchText.toLowerCase())
      );
    }

    if (selectedDateRange && selectedDateRange.length === 2) {
      filtered = filtered.filter(blotter => {
        const blotterDate = moment(blotter.dateCreated);
        return blotterDate.isBetween(selectedDateRange[0], selectedDateRange[1], null, '[]');
      });
    }

    setFilteredBlotters(filtered);
  };

  const handleViewClick = useCallback(async (record) => {
    try {
      setViewModalVisible(true);
      setViewBlotter(record);
      setViewSummonSubject(record?.subpoena?.subject || '');
      setViewSummonBody(record?.subpoena?.body || '');
      setViewSummonGeneratorVisible(false);
      setViewSummonRecipientEmail(
        record?.defendantUser?.email
        || record?.respondentEmail
        || record?.subpoena?.defendantEmail
        || ''
      );

      const response = await adminAPI.getBlotterById(record._id);
      if (response.data.success && response.data.data) {
        const detailedBlotter = response.data.data;
        setViewBlotter({
          ...record,
          ...detailedBlotter,
          attachments: getBlotterAttachments(detailedBlotter, record)
        });
        setViewSummonSubject(detailedBlotter.subpoena?.subject || record?.subpoena?.subject || '');
        setViewSummonBody(detailedBlotter.subpoena?.body || record?.subpoena?.body || '');
        setViewSummonRecipientEmail(
          detailedBlotter.defendantUser?.email
          || detailedBlotter.respondentEmail
          || detailedBlotter.subpoena?.defendantEmail
          || record?.defendantUser?.email
          || record?.respondentEmail
          || ''
        );
      }
    } catch (error) {
      console.error('Failed to load blotter details:', error);
      message.error('Failed to load blotter details');
    }
  }, []);

  useEffect(() => {
    const blotterId = location.state?.openBlotterId;
    if (!blotterId || openedBlotterNavigationKeyRef.current === location.key) {
      return;
    }

    openedBlotterNavigationKeyRef.current = location.key;
    navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: null
    });
    void handleViewClick({ _id: blotterId });
  }, [handleViewClick, location.hash, location.key, location.pathname, location.search, location.state, navigate]);

  const handleOpenResidentDetails = async (resident) => {
    const residentId = resident?._id || resident?.id;
    if (!residentId) {
      message.error('User details are unavailable for this blotter party.');
      return;
    }

    const requestId = residentDetailsRequestIdRef.current + 1;
    residentDetailsRequestIdRef.current = requestId;
    setResidentDetailsVisible(true);
    setResidentDetailsLoading(true);
    setResidentDetailsError('');
    setResidentDetailsUser(null);
    setResidentAuthenticatorLinked(null);

    try {
      const response = await adminAPI.getUserDetails(residentId);
      const data = response.data?.data;
      if (!response.data?.success || !data?.user || typeof data.authenticatorLinked !== 'boolean') {
        throw new Error(response.data?.message || 'Unexpected response while loading resident details');
      }

      if (residentDetailsRequestIdRef.current === requestId) {
        setResidentDetailsUser(data.user);
        setResidentAuthenticatorLinked(data.authenticatorLinked);
      }
    } catch (error) {
      console.error('Failed to load resident details:', error);
      if (residentDetailsRequestIdRef.current === requestId) {
        setResidentDetailsError(error.response?.data?.message || error.message || 'Failed to load resident details');
      }
    } finally {
      if (residentDetailsRequestIdRef.current === requestId) {
        setResidentDetailsLoading(false);
      }
    }
  };

  const handleCloseResidentDetails = () => {
    residentDetailsRequestIdRef.current += 1;
    setResidentDetailsVisible(false);
    setResidentDetailsLoading(false);
    setResidentDetailsError('');
    setResidentDetailsUser(null);
    setResidentAuthenticatorLinked(null);
  };

  const handleViewModalCancel = () => {
    setViewModalVisible(false);
    setViewBlotter(null);
    setViewSummonSubject('');
    setViewSummonBody('');
    setViewSummonRecipientEmail('');
    setViewSummonSendLoading(false);
    viewSummonSignatureDragRef.current = null;
  };

  const handleRescheduleClick = () => {
    if (!viewBlotter?.dateOfMeeting) {
      message.error('This blotter has no scheduled mediation date to reschedule.');
      return;
    }

    const currentDate = dayjs(viewBlotter.dateOfMeeting);
    if (!currentDate.isValid()) {
      message.error('The current mediation date is invalid.');
      return;
    }

    const currentTime = String(viewBlotter.mediationTime || '').slice(0, 5);
    setRescheduleDate(currentDate);
    setRescheduleTime(
      MEDIATION_SLOT_OPTIONS.some((slot) => slot.value === currentTime)
        ? currentTime
        : null
    );
    setRescheduleModalVisible(true);
  };

  const handleRescheduleSubmit = async () => {
    if (!viewBlotter || !rescheduleDate || !rescheduleTime) {
      message.warning('Select a new mediation date and time slot.');
      return;
    }

    const hasMediationSchedule = ACTIVE_MEDIATION_STATUSES.has(viewBlotter.status);
    if (hasMediationSchedule && !viewBlotter.scheduledMediationNumber) {
      message.error('This mediation has no schedule number. Update the mediation details before rescheduling.');
      return;
    }

    setRescheduleLoading(true);
    try {
      const response = await adminAPI.updateBlotterStatus(viewBlotter._id, {
        mediationDate: rescheduleDate.format('YYYY-MM-DD'),
        mediationTime: rescheduleTime,
        rescheduleMediation: true,
        ...(viewBlotter.scheduledMediationNumber
          ? { scheduledMediationNumber: viewBlotter.scheduledMediationNumber }
          : {})
      });
      const updatedBlotter = response.data?.data?.blotter;
      if (!response.data?.success || !updatedBlotter) {
        throw new Error(response.data?.message || 'Failed to reschedule mediation');
      }

      setViewBlotter((currentBlotter) => ({
        ...currentBlotter,
        ...updatedBlotter,
        attachments: getBlotterAttachments(updatedBlotter, currentBlotter)
      }));
      setRescheduleModalVisible(false);
      setScheduleCalendarRefresh((value) => value + 1);
      loadBlotters();
      message.success('Mediation date and time rescheduled successfully.');
    } catch (error) {
      console.error('Failed to reschedule mediation:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to reschedule mediation.');
    } finally {
      setRescheduleLoading(false);
    }
  };

  const handleUpdateFromView = () => {
    if (!viewBlotter) return;

    const blotterToUpdate = viewBlotter;
    handleViewModalCancel();
    handleUpdateClick(blotterToUpdate);
  };

  const handleOpenCertificateResend = () => {
    if (!viewBlotter) {
      return;
    }

    const certificateDocument = getBlotterSentDocuments(viewBlotter)
      .filter((document) => document?.documentType === 'certificate_to_file_action')
      .sort((left, right) => (
        (Date.parse(right.sentAt || right.uploadedAt || '') || 0)
        - (Date.parse(left.sentAt || left.uploadedAt || '') || 0)
      ))[0];
    const legacyCertificateNote = getBlotterNotesHistory(viewBlotter)
      .find((note) => /<(p|div|span|img|br)\b/i.test(note?.content || ''));
    const body = certificateDocument?.body
      || viewBlotter.subpoena?.body
      || legacyCertificateNote?.content
      || '';

    if (!body.trim()) {
      message.error('No saved Certificate to File Action was found to resend.');
      return;
    }

    setResendCertificateDraft({
      subject: certificateDocument?.subject
        || viewBlotter.subpoena?.subject
        || `Certificate to File Action - ${viewBlotter.caseNumber}`,
      body,
      complainantEmail: viewBlotter.complainantUser?.email
        || viewBlotter.complainantEmail
        || viewBlotter.subpoena?.complainantEmail
        || '',
      defendantEmail: viewBlotter.defendantUser?.email
        || viewBlotter.respondentEmail
        || viewBlotter.subpoena?.defendantEmail
        || ''
    });
    setResendCertificateRecipientTypes(
      certificateDocument
        ? getSentDocumentRecipientTypes(certificateDocument, viewBlotter)
        : []
    );
  };

  const handleResendCertificate = async () => {
    if (!viewBlotter || !resendCertificateDraft) {
      return;
    }

    if (resendCertificateRecipientTypes.length === 0) {
      message.warning('Select the Complainant, Defendant, or both as recipients');
      return;
    }

    const complainantEmail = resendCertificateDraft.complainantEmail.trim();
    const defendantEmail = resendCertificateDraft.defendantEmail.trim();
    const emailByRecipient = { complainant: complainantEmail, defendant: defendantEmail };
    const invalidRecipient = resendCertificateRecipientTypes.find((recipientType) => (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailByRecipient[recipientType])
    ));
    if (invalidRecipient) {
      message.warning(`Enter a valid ${invalidRecipient} email address`);
      return;
    }

    setResendCertificateLoading(true);
    try {
      const response = await adminAPI.sendCertificateEmail(viewBlotter.caseNumber, {
        subject: resendCertificateDraft.subject,
        body: resendCertificateDraft.body,
        recipientTypes: resendCertificateRecipientTypes,
        complainantEmail,
        defendantEmail
      });
      if (!response.data?.success) {
        message.error(response.data?.message || 'The certificate could not be resent');
        return;
      }

      const sentDocument = response.data.data?.document;
      const activity = response.data.data?.activity;
      if (sentDocument) {
        setViewBlotter((currentBlotter) => {
          if (!currentBlotter) {
            return currentBlotter;
          }

          const currentDocuments = Array.isArray(currentBlotter.generatedDocuments)
            ? currentBlotter.generatedDocuments
            : [];
          const matchingDocumentIndex = currentDocuments.findIndex((document) => (
            document?._id === sentDocument._id
            || (
              document?.documentType === 'certificate_to_file_action'
              && !document.sentAt
              && (
                document.body === resendCertificateDraft.body
                || document.body === sentDocument.body
              )
            )
          ));
          const generatedDocuments = matchingDocumentIndex >= 0
            ? currentDocuments.map((document, index) => (
              index === matchingDocumentIndex ? sentDocument : document
            ))
            : [...currentDocuments, sentDocument];

          return {
            ...currentBlotter,
            generatedDocuments,
            activityHistory: activity
              ? [...(Array.isArray(currentBlotter.activityHistory) ? currentBlotter.activityHistory : []), activity]
              : currentBlotter.activityHistory
          };
        });
      }

      setResendCertificateDraft(null);
      setResendCertificateRecipientTypes([]);
      loadBlotters();
      if (response.data.data?.documentArchived === false) {
        message.warning(response.data.message || 'Certificate sent and recorded, but its downloadable archive was unavailable.');
      } else {
        message.success(response.data.message || 'Certificate resent successfully');
      }
    } catch (error) {
      console.error('Failed to resend Certificate to File Action:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to resend certificate');
    } finally {
      setResendCertificateLoading(false);
    }
  };

  const handlePrintBlotter = () => {
    if (!viewBlotter) return;

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      message.error('Unable to open print preview. Please allow pop-ups for this site.');
      return;
    }

    const escapeHtml = (value) => String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const formatPrintDate = (value) => {
      if (!value) return 'N/A';

      const date = moment(value);
      return date.isValid() ? date.format('MMMM DD, YYYY') : 'N/A';
    };
    const renderFields = (fields) => `
      <dl>
        ${fields.map(([label, value]) => `
          <div class="field">
            <dt>${escapeHtml(label)}</dt>
            <dd>${escapeHtml(value || 'N/A')}</dd>
          </div>
        `).join('')}
      </dl>
    `;
    const caseTitle = viewBlotter.title
      || viewBlotter.caseTitle
      || viewBlotter.blotterTitle
      || 'Blotter Case';
    const caseFields = [
      ['Case Number', viewBlotter.caseNumber],
      ['Status', getStatusLabel(viewBlotter.status)],
      ['Date Filed', formatPrintDate(viewBlotter.dateCreated || viewBlotter.createdAt)],
      ['Complainant', viewBlotter.isAnonymous ? 'Anonymous' : viewBlotter.complainant],
      ['Respondent', viewBlotter.respondent]
    ];
    const incidentFields = [
      ['Category', viewBlotter.category],
      ['Subcategory', viewBlotter.subCategory],
      ['Incident Date', viewBlotter.incidentDate ? formatPrintDate(viewBlotter.incidentDate) : null],
      ['Location', viewBlotter.location],
      ['Filing Purpose', viewBlotter.isForKpMediation === undefined
        ? null
        : viewBlotter.isForKpMediation ? 'KP Mediation / Conciliation' : 'Record Purposes Only']
    ].filter(([, value]) => value !== undefined && value !== null && value !== '');
    const mediationTime = viewBlotter.mediationTime
      ? moment(viewBlotter.mediationTime, 'HH:mm').format('h:mm A')
      : '';
    const pangkatMembers = [
      ['Member 1', viewBlotter.pangkatMembers?.member1],
      ['Member 2', viewBlotter.pangkatMembers?.member2],
      ['Member 3', viewBlotter.pangkatMembers?.member3]
    ].filter(([, name]) => typeof name === 'string' && name.trim());
    const documentationHistory = viewNotesHistory.length > 0 ? `
      <section>
        <h2>Barangay Secretary's Documentation</h2>
        ${viewNotesHistory.map((note) => {
          const savedAt = note.savedAt ? moment(note.savedAt) : null;
          const savedAtLabel = savedAt?.isValid()
            ? savedAt.format('MMMM DD, YYYY hh:mm A')
            : 'Saved time not recorded';
          return `
            <div class="documentation-note">
              <strong>${escapeHtml(savedAtLabel)}</strong>
              <div class="narrative">${escapeHtml(note.content)}</div>
            </div>
          `;
        }).join('')}
      </section>
    ` : '';
    const printHtml = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(viewBlotter.caseNumber || 'Blotter')} - Blotter Copy</title>
          <style>
            @page { margin: 20mm; }
            body { color: #111827; font-family: Arial, sans-serif; line-height: 1.5; margin: 32px; }
            header { border-bottom: 2px solid #1f2937; margin-bottom: 24px; padding-bottom: 12px; }
            h1 { font-size: 22px; margin: 0 0 4px; }
            h2 { border-bottom: 1px solid #d1d5db; font-size: 16px; margin: 0 0 10px; padding-bottom: 4px; }
            section { break-inside: avoid; margin: 20px 0; }
            dl { margin: 0; }
            .field { border-bottom: 1px solid #e5e7eb; display: grid; gap: 12px; grid-template-columns: 160px 1fr; padding: 7px 0; }
            dt { font-weight: 600; }
            dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
            .narrative { overflow-wrap: anywhere; white-space: pre-wrap; }
            .documentation-note { margin: 0 0 14px; }
          </style>
        </head>
        <body>
          <header>
            <h1>Blotter Case Copy</h1>
            <div>${escapeHtml(caseTitle)}</div>
          </header>
          <section>
            <h2>Case Information</h2>
            ${renderFields(caseFields)}
          </section>
          <section>
            <h2>Incident Details</h2>
            ${renderFields(incidentFields)}
          </section>
          ${viewBlotter.description ? `
            <section>
              <h2>Chronological Narrative</h2>
              <div class="narrative">${escapeHtml(viewBlotter.description)}</div>
            </section>
          ` : ''}
          ${documentationHistory}
          ${viewBlotter.dateOfMeeting ? `
            <section>
              <h2>Schedule</h2>
              ${renderFields([[
                'Mediation Date',
                `${formatPrintDate(viewBlotter.dateOfMeeting)}${mediationTime ? ` at ${mediationTime}` : ''}`
              ]])}
            </section>
          ` : ''}
          ${viewBlotter.resolution ? `
            <section>
              <h2>Resolution</h2>
              <div class="narrative">${escapeHtml(viewBlotter.resolution)}</div>
            </section>
          ` : ''}
          ${pangkatMembers.length > 0 ? `
            <section>
              <h2>Pangkat Tagapagkasundo Members</h2>
              ${renderFields(pangkatMembers)}
            </section>
          ` : ''}
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(printHtml);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  const handleAttachmentClick = (attachment) => {
    const resourceType = attachment?.resourceType || attachment?.type || '';
    const url = getAttachmentUrl(attachment);
    if (!url) {
      if (typeof attachment?.body === 'string' && attachment.body.trim()) {
        setAttachmentPreview(attachment);
        setAttachmentPreviewVisible(true);
      }
      return;
    }

    // Open documents directly in new tab instead of preview modal
    if (resourceType === 'document' || /\.pdf$|\.html?$|\.docx?$|\.xlsx?$|\.txt$/i.test(url)) {
      window.open(url, '_blank');
      return;
    }

    setAttachmentPreview(attachment);
    setAttachmentPreviewVisible(true);
  };

  const handleAttachmentPreviewCancel = () => {
    setAttachmentPreviewVisible(false);
    setAttachmentPreview(null);
  };

  const resolveApiAssetUrl = (assetUrl) => {
    if (!assetUrl || /^https?:\/\//i.test(assetUrl) || assetUrl.startsWith('data:')) return assetUrl;
    const apiOrigin = process.env.REACT_APP_API_URL
      ? process.env.REACT_APP_API_URL.replace(/\/api\/?$/, '')
      : `${window.location.protocol}//${window.location.hostname}:5000`;
    return `${apiOrigin}${assetUrl.startsWith('/') ? assetUrl : `/${assetUrl}`}`;
  };

  const getAttachmentUrl = (attachment) => {
    const rawUrl = attachment?.url || attachment?.secure_url || attachment?.secureUrl || attachment?.path || '';
    return resolveApiAssetUrl(rawUrl);
  };

  const handleSavedDocumentClick = (documentItem) => {
    const documentUrl = getAttachmentUrl(documentItem);
    if (documentUrl) {
      handleAttachmentClick({ ...documentItem, url: documentUrl });
      return;
    }

    if (!documentItem?.body) {
      return;
    }

    const documentBlob = new Blob([
      `<!doctype html><html><head><meta charset="utf-8"></head><body>${documentItem.body}</body></html>`
    ], { type: 'text/html;charset=utf-8' });
    const downloadUrl = URL.createObjectURL(documentBlob);
    const downloadLink = document.createElement('a');
    downloadLink.href = downloadUrl;
    downloadLink.download = documentItem.filename || 'certificate_to_file_action.html';
    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  };

  const isVideoAttachment = (attachment) => {
    const resourceType = attachment?.resourceType || attachment?.type || '';
    const format = attachment?.format || '';
    return resourceType === 'video' || /mp4|mov|webm|m4v|avi|mkv/i.test(format);
  };

  const saveBlotterUpdate = async (blotterId, updateData) => {
    const response = await adminAPI.updateBlotterStatus(blotterId, updateData);
    const updatedBlotter = response.data?.data?.blotter;
    if (!response.data?.success || !updatedBlotter) {
      throw new Error(response.data?.message || 'The updated blotter was not returned by the server.');
    }

    setBlotters((currentBlotters) => currentBlotters.map((blotter) => (
      String(blotter._id) === String(updatedBlotter._id)
        ? {
            ...blotter,
            ...updatedBlotter,
            attachments: getBlotterAttachments(updatedBlotter, blotter)
          }
        : blotter
    )));
    setViewBlotter((currentBlotter) => (
      currentBlotter && String(currentBlotter._id) === String(updatedBlotter._id)
        ? {
            ...currentBlotter,
            ...updatedBlotter,
            attachments: getBlotterAttachments(updatedBlotter, currentBlotter)
          }
        : currentBlotter
    ));

    return response;
  };

  const handleUpdateClick = (record) => {
    const defaultTemplateKey = documentTemplateOptions.find((option) => option.value === 'subpoena')?.value
      || documentTemplateOptions[0]?.value
      || 'subpoena';
    const hasManualDefendant = record?.defendantAccountResolution === 'manually-entered'
      || record?.isDefendantManuallyEntered === true;
    setSelectedBlotter(record);
    setResolutionStatus(null);
    setDocumentation('');
    setMediationDate(null);
    setMediationTime(null);
    setScheduleCalendarDate(dayjs());
    setScheduledMediationNumber(null);
    setPangkatMembers(record?.pangkatMembers || { member1: '', member2: '', member3: '' });
    defendantSearchRequestIdRef.current += 1;
    setDefendantSearchLoading(false);
    setDefendantOptions([]);
    setDefendantSearchQuery('');
    setDefendantSearchPerformed(false);
    setSelectedDefendant(record?.defendantUser || null);
    setIsManualDefendantEntry(hasManualDefendant);
    setManualDefendantInfo({
      firstName: record?.respondentFirstName || '',
      lastName: record?.respondentLastName || '',
      address: record?.respondentAddress || '',
      phoneNumber: record?.respondentContactNumber || '',
      relationship: record?.respondentRelationship || ''
    });
    setDefendantAccountResolution(
      record?.defendantAccountResolution
      || (hasManualDefendant ? 'manually-entered' : null)
      || (record?.defendantAccountNotFound ? 'no-matching-account' : null)
    );
    setSubpoenaSubject(record?.subpoena?.subject || '');
    setSubpoenaBody(record?.subpoena?.body || '');
    setComplainantEmail(
      record?.complainantUser?.email
      || record?.sourceComplaint?.user?.email
      || record?.subpoena?.complainantEmail
      || ''
    );
    setDefendantEmail(
      record?.defendantUser?.email
      || record?.respondentEmail
      || record?.subpoena?.defendantEmail
      || ''
    );
    setDocumentEmailRecipients([]);
    setSendDocumentLoading(false);
    setSendSummonLoading(false);
    setBlotterUpdatedForSummonEmail(false);
    setSelectedLetterTemplate(defaultTemplateKey);
    setUpdateModalVisible(true);
  };

  const isNewAppSubmission = filterType === 'new' || selectedBlotter?.status === 'new';
  const isInitialScheduleUpdate = isNewAppSubmission;
  const isOngoingSection = filterType === 'ongoing';
  const isKpMediationBlotter = isKpMediationRecord(selectedBlotter);
  const isRecordPurposeAppBlotter = isInitialScheduleUpdate
    && Boolean(selectedBlotter?.sourceComplaint)
    && hasRecordedFilingPurpose(selectedBlotter)
    && !isKpMediationBlotter;
  const isLegacyAppFilingPurposeUnknown = isInitialScheduleUpdate
    && Boolean(selectedBlotter?.sourceComplaint)
    && !hasRecordedFilingPurpose(selectedBlotter);
  const isCertificateDocument = resolutionStatus === 'certificate-action'
    && selectedBlotter?.status === 'lupon';
  const isOngoingRecordVisitUpdate = isOngoingSection
    && !isKpMediationBlotter
    && resolutionStatus === 'ongoing-no-mediation';
  const isRecordPurposeAction = isRecordPurposeAppBlotter
    && resolutionStatus === 'recorded';
  const getNextMediationStatus = () => {
    if (selectedBlotter?.status === 'ongoing') {
      return 'ongoing-2nd';
    }
    return 'ongoing-3rd';
  };

  const getNextMediationLabel = () => {
    return 'Unresolved - Schedule another Mediation';
  };

  const getNextMediationScheduleLabel = () => {
    const nextNumber = Number(scheduledMediationNumber)
      || (Number(selectedBlotter?.scheduledMediationNumber) || 1) + 1;
    return `Schedule ${getMediationNumberLabel(nextNumber)} Date`;
  };

  const getScheduleDateLabel = () => {
    if (resolutionStatus === 'ongoing-no-mediation') {
      return 'Schedule Visit Date';
    }
    if (resolutionStatus === 'ongoing') {
      return 'Schedule Mediation Date';
    }
    return 'Schedule Date';
  };

  const getScheduleTimeLabel = () => {
    if (resolutionStatus === 'ongoing-no-mediation') {
      return 'Visit Time';
    }
    if (resolutionStatus === 'ongoing') {
      return 'Mediation Time';
    }
    return 'Schedule Time';
  };

  const getUserDisplayName = (user) => {
    if (!user) return '';
    return `${user.firstName || ''} ${user.lastName || ''}`.trim();
  };

  const handleDefendantSearch = async (query) => {
    const trimmedQuery = (query || '').trim();

    if (trimmedQuery.length < 2) {
      setDefendantOptions([]);
      setDefendantSearchPerformed(false);
      setDefendantAccountResolution(null);
      message.info('Enter at least 2 characters to search for an account');
      return;
    }

    const requestId = ++defendantSearchRequestIdRef.current;
    setDefendantSearchQuery(trimmedQuery);
    setDefendantOptions([]);
    setDefendantSearchPerformed(false);
    setDefendantAccountResolution(null);

    try {
      setDefendantSearchLoading(true);
      const params = {
        search: trimmedQuery,
        limit: 100,
        filterType: 'active'
      };
      const firstResponse = await adminAPI.searchUsers({ ...params, page: 1 });
      const firstData = firstResponse.data?.data;
      if (!firstResponse.data?.success || !Array.isArray(firstData?.users)) {
        throw new Error(firstResponse.data?.message || 'Unexpected response while searching user accounts');
      }
      const totalPages = firstData.pagination?.total;
      if (!Number.isInteger(totalPages) || totalPages < 0) {
        throw new Error('Unexpected pagination data while searching user accounts');
      }

      const remainingPages = await Promise.all(
        Array.from({ length: Math.max(totalPages - 1, 0) }, (_, index) => (
          adminAPI.searchUsers({ ...params, page: index + 2 })
        ))
      );
      const users = [...firstData.users];
      remainingPages.forEach((response) => {
        const pageData = response.data?.data;
        if (!response.data?.success || !Array.isArray(pageData?.users)) {
          throw new Error(response.data?.message || 'Unexpected response while loading matching user accounts');
        }
        users.push(...pageData.users);
      });

      if (requestId === defendantSearchRequestIdRef.current) {
        setDefendantOptions(users);
        setDefendantSearchPerformed(true);
      }
    } catch (error) {
      console.error('Failed to search defendants:', error);
      if (requestId === defendantSearchRequestIdRef.current) {
        setDefendantSearchPerformed(false);
        message.error(error.response?.data?.message || error.message || 'Failed to search defendants');
      }
    } finally {
      if (requestId === defendantSearchRequestIdRef.current) {
        setDefendantSearchLoading(false);
      }
    }
  };

  const handleSelectDefendant = (defendantId) => {
    const match = defendantOptions.find((user) => user._id === defendantId);
    if (match) {
      setSelectedDefendant(match);
      setDefendantEmail(match.email || '');
      setDefendantAccountResolution(null);
      setIsManualDefendantEntry(false);
      setManualDefendantInfo({
        firstName: '',
        lastName: '',
        address: '',
        phoneNumber: '',
        relationship: ''
      });
    }
  };

  const handleEnterManualDefendant = () => {
    defendantSearchRequestIdRef.current += 1;
    setDefendantSearchLoading(false);
    setDefendantOptions([]);
    setDefendantSearchQuery('');
    setDefendantSearchPerformed(false);
    setSelectedDefendant(null);
    setDefendantEmail('');
    setDefendantAccountResolution('manually-entered');
    setIsManualDefendantEntry(true);
    setManualDefendantInfo({
      firstName: '',
      lastName: '',
      address: '',
      phoneNumber: '',
      relationship: ''
    });
  };

  const handleReturnToDefendantSearch = () => {
    defendantSearchRequestIdRef.current += 1;
    setDefendantSearchLoading(false);
    setDefendantOptions([]);
    setDefendantSearchQuery('');
    setDefendantSearchPerformed(false);
    setDefendantAccountResolution(null);
    setIsManualDefendantEntry(false);
    setManualDefendantInfo({
      firstName: '',
      lastName: '',
      address: '',
      phoneNumber: '',
      relationship: ''
    });
  };

  const createDocumentDraft = ({
    blotter,
    templateKey,
    selectedDefendant: documentDefendant,
    mediationDate: documentMediationDate,
    mediationTime: documentMediationTime,
    scheduledMediationNumber: documentMediationNumber
  }) => {
    const scheduleDateText = documentMediationDate?.isValid?.()
      ? documentMediationDate.format('MMMM DD, YYYY')
      : '';
    const scheduleTimeText = documentMediationTime?.isValid?.()
      ? documentMediationTime.format('hh:mm A')
      : '';
    const mediationNumber = documentMediationNumber || 1;
    const mediationNumberLabel = getMediationNumberLabel(mediationNumber);
    const defendantName = getUserDisplayName(documentDefendant)
      || blotter.respondentName
      || blotter.respondent
      || 'Defendant';
    const defendantAddress = formatAddress(documentDefendant?.address || blotter?.defendantUser?.address)
      || blotter.respondentAddress
      || '';
    const complainantAddress = formatAddress(
      blotter?.complainantUser?.address ||
      blotter?.sourceComplaint?.user?.address
    );

    const selectedTemplate = documentTemplates[templateKey]
      || (templateKey === 'subpoena' || templateKey === 'certificate_to_file_action' ? {} : null);
    if (!selectedTemplate) {
      return null;
    }
    const logoHtml = selectedTemplate.headerImageUrl
      ? `<img src="${selectedTemplate.headerImageUrl}" alt="${selectedTemplate.headerImageAlt || 'Municipality Logo'}" style="max-height: 90px; max-width: 260px; object-fit: contain; display: inline-block;" />`
      : '';

    let subjectTemplate = selectedTemplate.subjectTemplate;
    let bodyTemplate = selectedTemplate.bodyTemplate;

    if (!subjectTemplate) {
      subjectTemplate = templateKey === 'certificate_to_file_action'
        ? 'Certificate to File Action - {{caseNumber}}'
        : templateKey === 'subpoena'
          ? 'Summon Notice - {{caseNumber}}'
          : `${selectedTemplate.name || 'Document'} - {{caseNumber}}`;
    }

    if (!bodyTemplate) {
      if (templateKey === 'certificate_to_file_action') {
        bodyTemplate = (
          '<div style="text-align:center; margin-bottom: 16px;">{{logoHtml}}</div>' +
          '<div style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.7; color: #111827;">' +
          '<p style="margin-top: 0;"><strong>CERTIFICATE TO FILE ACTION</strong></p>' +
          '<p>For blotter case {{caseNumber}}, this certifies that barangay-level mediation interventions were completed and further filing action is endorsed.</p>' +
          '<p>Complainant: {{complainantName}}<br />Respondent: {{defendantName}}<br />Date prepared: {{todayDate}}</p>' +
          '<p>Prepared by Barangay Admin</p>' +
          '</div>'
        );
      } else {
        if (templateKey !== 'subpoena') {
          return null;
        }
        bodyTemplate = (
          '<div style="text-align:center; margin-bottom: 16px;">{{logoHtml}}</div>' +
          '<div style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.7; color: #111827;">' +
          '<p style="margin-top: 0;">This is to inform {{defendantName}} regarding blotter case {{caseNumber}}.</p>' +
          '<p>Complainant: {{complainantName}}<br />Complainant Address: {{complainantAddress}}<br />Respondent: {{defendantName}}<br />Defendant Address: {{defendantAddress}}</p>' +
          '<p>You are required to appear for the {{mediationNumberLabel}} on {{scheduleDate}} at {{scheduleTime}}.</p>' +
          '<p>Date prepared: {{todayDate}}</p>' +
          '<p>Please bring any supporting documents and arrive at least 15 minutes before the schedule.</p>' +
          '</div>'
        );
      }
    }

    if (!/<[^>]+>/.test(bodyTemplate)) {
      const paragraphs = bodyTemplate
        .replace(/\\n/g, '\n')
        .split(/\r?\n/)
        .map((line) => `<p>${line.trim() || '&nbsp;'}</p>`)
        .join('');
      bodyTemplate = (
        `${logoHtml ? `<div style="text-align:center; margin-bottom: 16px;">${logoHtml}</div>` : ''}` +
        '<div style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.7; color: #111827;">' +
        paragraphs +
        '</div>'
      );
    }

    const templateValues = {
      caseNumber: blotter.caseNumber,
      complainantName: blotter.complainant,
      defendantName,
      defendantAddress,
      defendantEmail: documentDefendant?.email || blotter.respondentEmail || '',
      defendantPhone: documentDefendant?.phoneNumber || blotter.respondentContactNumber || '',
      complainantAddress,
      scheduleDate: scheduleDateText,
      scheduleTime: scheduleTimeText,
      mediationNumber,
      mediationNumberLabel,
      today: moment().format('MMMM DD, YYYY'),
      todayDate: moment().format('MMMM DD, YYYY'),
      remarks: 'Prepared by Barangay Admin for certificate to file action.',
      logoHtml
    };

    return {
      subject: renderTemplate(subjectTemplate, templateValues),
      body: renderTemplate(bodyTemplate, templateValues)
    };
  };

  const generateDocumentDraft = (templateKey = selectedLetterTemplate) => {
    if (!selectedBlotter) {
      return;
    }
    if (!documentTemplateOptions.some((option) => option.value === templateKey)) {
      message.error('Select an active document template.');
      return;
    }

    const draft = createDocumentDraft({
      blotter: selectedBlotter,
      templateKey,
      selectedDefendant: selectedDefendant || selectedBlotter.defendantUser || null,
      mediationDate: mediationDate || (selectedBlotter.dateOfMeeting ? dayjs(selectedBlotter.dateOfMeeting) : null),
      mediationTime: mediationTime || (selectedBlotter.mediationTime
        ? moment(selectedBlotter.mediationTime, 'HH:mm')
        : null),
      scheduledMediationNumber: scheduledMediationNumber || selectedBlotter.scheduledMediationNumber || 1
    });
    if (!draft) {
      message.error('The selected document template is unavailable or has no content.');
      return;
    }

    setSubpoenaSubject(draft.subject);
    setSubpoenaBody(draft.body);
    setSelectedLetterTemplate(templateKey);
    message.success(
      templateKey === 'certificate_to_file_action'
        ? 'Certificate generated from the selected template'
        : templateKey === 'subpoena'
          ? 'Summon generated from the selected template'
          : 'Document generated from the selected template'
    );
  };

  const generateViewSummonDraft = () => {
    if (!viewBlotter) {
      return;
    }

    const viewMediationDate = viewBlotter.dateOfMeeting ? dayjs(viewBlotter.dateOfMeeting) : null;
    const viewMediationTime = viewBlotter.mediationTime
      ? moment(viewBlotter.mediationTime, 'HH:mm')
      : null;
    if (
      viewBlotter.status !== 'lupon'
      && (!viewMediationDate?.isValid() || !viewMediationTime?.isValid())
    ) {
      message.warning('Please set the mediation schedule date and time first');
      return;
    }

    const draft = createDocumentDraft({
      blotter: viewBlotter,
      templateKey: 'subpoena',
      selectedDefendant: viewBlotter.defendantUser || null,
      mediationDate: viewMediationDate?.isValid() ? viewMediationDate : null,
      mediationTime: viewMediationTime?.isValid() ? viewMediationTime : null,
      scheduledMediationNumber: viewBlotter.scheduledMediationNumber || 1
    });
    setViewSummonSubject(draft.subject);
    setViewSummonBody(draft.body);
    message.success('Summon generated from the selected template');
  };

  const handlePrintDocument = async (printOptions = {}) => {
    const printBlotter = printOptions.blotter || selectedBlotter;
    const documentType = printOptions.documentType || selectedLetterTemplate;
    const printSubject = String(printOptions.subject ?? subpoenaSubject ?? '');
    const printBody = String(printOptions.body ?? subpoenaBody ?? '');
    if (!printSubject.trim() || !printBody.trim()) {
      message.warning('Generate the selected document before printing');
      return;
    }
    if (!printBlotter?._id) {
      message.error('Unable to record the print status because no blotter is selected.');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      message.error('Unable to open print preview. Please allow pop-ups for this site.');
      return;
    }

    const safeText = (text) => String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const isHtmlBody = /<[^>]+>/.test(printBody);
    const bodyHtml = isHtmlBody
      ? printBody
      : `<pre style="white-space: pre-wrap; margin: 0;">${safeText(printBody)}</pre>`;

    printWindow.document.write(`
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>${safeText(printSubject)}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: ${SUMMON_PAGE_MARGIN}px; line-height: 1.5; }
          .header { margin-bottom: 24px; }
          .document-body .ql-editor {
            box-sizing: border-box;
            position: relative;
            min-height: 280px;
            padding: 12px 15px;
            overflow: visible;
            line-height: 1.42;
            white-space: pre-wrap;
            word-wrap: break-word;
            font-family: Helvetica, Arial, sans-serif;
            font-size: 13px;
          }
          .document-body .ql-editor p,
          .document-body .ql-editor ol,
          .document-body .ql-editor pre,
          .document-body .ql-editor blockquote,
          .document-body .ql-editor h1,
          .document-body .ql-editor h2,
          .document-body .ql-editor h3,
          .document-body .ql-editor h4,
          .document-body .ql-editor h5,
          .document-body .ql-editor h6 {
            margin: 0;
            padding: 0;
          }
          .document-body .ql-align-center { text-align: center; }
          .document-body .ql-align-right { text-align: right; }
          .document-body .ql-align-justify { text-align: justify; }
          .document-body .document-signature-overlay {
            position: absolute;
            display: block;
            z-index: 5;
          }
          .document-body .document-signature-overlay img {
            display: block;
            width: 100%;
            height: auto;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <h3>${safeText(printSubject)}</h3>
          <p>Case Number: ${safeText(printBlotter.caseNumber)}</p>
        </div>
        <div class="document-body">
          <div class="ql-editor">${bodyHtml}</div>
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    try {
      printWindow.print();
    } catch (error) {
      console.error('Failed to open generated document print dialog:', error);
      message.error('The print dialog could not be opened.');
      return;
    }

    try {
      const response = await adminAPI.markGeneratedDocumentPrinted(printBlotter._id, {
        documentType,
        subject: printSubject,
        body: printBody
      });
      const printedDocument = response.data?.data?.document;
      if (!printedDocument) {
        throw new Error('The server did not return the saved print status.');
      }

      const updateBlotterDocument = (record) => {
        if (!record || String(record._id) !== String(printBlotter._id)) {
          return record;
        }

        const generatedDocuments = Array.isArray(record.generatedDocuments)
          ? [...record.generatedDocuments]
          : [];
        const matchingIndex = generatedDocuments.findIndex((document) => (
          (printedDocument._id && String(document?._id) === String(printedDocument._id))
          || (
            document?.documentType === documentType
            && document?.body === printBody
          )
        ));
        if (matchingIndex >= 0) {
          generatedDocuments[matchingIndex] = {
            ...generatedDocuments[matchingIndex],
            ...printedDocument
          };
        } else {
          generatedDocuments.push(printedDocument);
        }

        return { ...record, generatedDocuments };
      };

      setBlotters((records) => records.map(updateBlotterDocument));
      setSelectedBlotter(updateBlotterDocument);
      setViewBlotter(updateBlotterDocument);
      message.success('Print status recorded for this document.');
    } catch (error) {
      console.error('Failed to record generated document print status:', error);
      message.error(
        error.response?.data?.message
        || 'The document was sent to print, but its print status could not be saved.'
      );
    }
  };

  const handleSendGeneratedDocumentEmail = async () => {
    if (!selectedBlotter || !subpoenaSubject.trim() || !subpoenaBody.trim()) {
      message.warning('Generate and review the document before sending');
      return;
    }

    if (documentEmailRecipients.length === 0) {
      message.warning('Select the Complainant, Defendant, or both as recipients');
      return;
    }

    const recipientEmails = {
      complainant: complainantEmail.trim(),
      defendant: defendantEmail.trim()
    };
    const invalidRecipient = documentEmailRecipients.find((recipientType) => (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmails[recipientType])
    ));
    if (invalidRecipient) {
      message.warning(`Enter a valid ${invalidRecipient} email address`);
      return;
    }

    setSendDocumentLoading(true);
    try {
      const response = await adminAPI.sendGeneratedDocumentEmail(selectedBlotter.caseNumber, {
        documentType: selectedLetterTemplate,
        subject: subpoenaSubject,
        body: subpoenaBody,
        recipientTypes: documentEmailRecipients,
        complainantEmail: recipientEmails.complainant,
        defendantEmail: recipientEmails.defendant
      });
      if (!response.data?.success) {
        throw new Error(response.data?.message || 'The document email could not be sent');
      }

      if (response.data.data?.documentArchived === false) {
        message.warning(response.data.message || 'Document sent and recorded, but its downloadable archive was unavailable.');
      } else {
        message.success(response.data.message || 'Document sent successfully');
      }
      loadBlotters();
    } catch (error) {
      console.error('Generated document email error:', error);
      message.error(
        error.response?.data?.error
          || error.response?.data?.message
          || error.message
          || 'Failed to send generated document email'
      );
    } finally {
      setSendDocumentLoading(false);
    }
  };

  const handleSendSummonFromView = async () => {
    if (!viewBlotter) {
      return;
    }

    if (!viewSummonSubject.trim() || !viewSummonBody.trim()) {
      message.warning('Generate and review the summon before sending it');
      return;
    }

    const recipientEmail = viewSummonRecipientEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      message.warning('Enter a valid defendant email address before sending the summon');
      return;
    }

    setViewSummonSendLoading(true);
    try {
      const response = await adminAPI.sendSubpoenaEmail(viewBlotter.caseNumber, {
        subject: viewSummonSubject,
        body: viewSummonBody,
        defendantEmail: recipientEmail,
        recipientType: 'defendant'
      });
      if (!response.data?.success) {
        throw new Error(response.data?.message || 'The summon email could not be sent');
      }

      if (response.data.data?.documentArchived === false) {
        message.warning(response.data.message || 'Summon sent, but its downloadable archive could not be attached.');
      } else {
        message.success(response.data.message || 'Summon sent and saved under Sent Documents.');
      }

      loadBlotters();
      await handleViewClick(viewBlotter);
    } catch (error) {
      console.error('Summon email error:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to send summon email');
    } finally {
      setViewSummonSendLoading(false);
    }
  };

  const handleUpdateSubmit = async ({ sendSummonEmail: shouldSendSummonEmail = false } = {}) => {
    if (!resolutionStatus) {
      message.warning('Please select an action');
      return;
    }

    if (
      isCertificateDocument
      && (
        selectedLetterTemplate !== 'certificate_to_file_action'
        || !subpoenaSubject.trim()
        || !subpoenaBody.trim()
      )
    ) {
      message.warning('Generate and review the Certificate to File Action before updating');
      return;
    }

    if (!documentation.trim()) {
      message.warning('Documentation is required');
      return;
    }

    if (shouldSendSummonEmail) {
      if (!subpoenaSubject.trim() || !subpoenaBody.trim()) {
        message.warning('Generate the summon before sending it');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(defendantEmail.trim())) {
        message.warning('Enter a valid defendant email address before sending the summon');
        return;
      }
    }

    if (resolutionStatus === 'lupon') {
      const memberNames = [pangkatMembers.member1, pangkatMembers.member2, pangkatMembers.member3];
      if (memberNames.some((name) => !name?.trim())) {
        message.warning('Please provide all three Pangkat Tagapagkasundo member names');
        return;
      }
    }

    if (isInitialScheduleUpdate && !isRecordPurposeAction) {
      if (resolutionStatus === 'ongoing' && !selectedDefendant?._id && !defendantAccountResolution) {
        message.warning('Attach a defendant account or select how to proceed without linking one');
        return;
      }
      if (
        resolutionStatus === 'ongoing'
        && isManualDefendantEntry
        && [
          manualDefendantInfo.firstName,
          manualDefendantInfo.lastName,
          manualDefendantInfo.address,
          manualDefendantInfo.relationship
        ].some((value) => !value.trim())
      ) {
        message.warning('Enter the defendant’s first name, last name, address, and relationship.');
        return;
      }

      if (!mediationDate || !mediationTime) {
        message.warning('Please schedule date and time before updating this blotter');
        return;
      }
      if (resolutionStatus !== 'ongoing-no-mediation' && !scheduledMediationNumber) {
        message.warning('Please select a mediation number, date, and time slot');
        return;
      }

    } else {
      if (isOngoingRecordVisitUpdate && (!mediationDate || !mediationTime)) {
        message.warning('Please schedule a visit date and time before updating this blotter');
        return;
      }

      const nextMediationStatus = getNextMediationStatus();

      if (
        nextMediationStatus
        && resolutionStatus === nextMediationStatus
        && (!mediationDate || !mediationTime || !scheduledMediationNumber)
      ) {
        message.warning('Please select a mediation number, date, and time for the mediation');
        return;
      }
    }

    if (blotterUpdatedForSummonEmail && !shouldSendSummonEmail) {
      message.info('The blotter update is already saved. Retry the summon email or close this window.');
      return;
    }

    setUpdateLoading(!shouldSendSummonEmail && !blotterUpdatedForSummonEmail);
    setSendSummonLoading(shouldSendSummonEmail);
    let blotterWasSaved = blotterUpdatedForSummonEmail;
    try {
      const updateData = {
        status: resolutionStatus,
        documentation,
        mediationDate: mediationDate ? mediationDate.format('YYYY-MM-DD') : null,
        mediationTime: mediationTime ? mediationTime.format('HH:mm') : null,
        scheduledMediationNumber,
        pangkatMembers: resolutionStatus === 'lupon'
          ? {
              member1: pangkatMembers.member1.trim(),
              member2: pangkatMembers.member2.trim(),
              member3: pangkatMembers.member3.trim()
            }
          : undefined
      };
      if (isLegacyAppFilingPurposeUnknown) {
        updateData.isForKpMediation = resolutionStatus === 'ongoing';
      }

      if (subpoenaSubject.trim() && subpoenaBody.trim()) {
        updateData.subpoenaEnabled = true;
        updateData.documentType = selectedLetterTemplate;
        updateData.subpoenaSubject = subpoenaSubject;
        updateData.subpoenaBody = subpoenaBody;
      }

      if (isNewAppSubmission && resolutionStatus === 'ongoing') {
        updateData.defendantId = selectedDefendant?._id;
        if (!selectedDefendant?._id) {
          updateData.defendantAccountResolution = defendantAccountResolution;
          if (isManualDefendantEntry) {
            updateData.manualDefendantEntry = true;
            updateData.defendantFirstName = manualDefendantInfo.firstName.trim();
            updateData.defendantLastName = manualDefendantInfo.lastName.trim();
            updateData.defendantAddress = manualDefendantInfo.address.trim();
            updateData.defendantPhoneNumber = manualDefendantInfo.phoneNumber.trim();
            updateData.defendantRelationship = manualDefendantInfo.relationship.trim();
          }
        }
        if (selectedLetterTemplate === 'subpoena' && subpoenaSubject.trim() && subpoenaBody.trim()) {
          updateData.defendantEmail = defendantEmail.trim() || undefined;
        }
      }

      if (shouldSendSummonEmail) {
        if (!blotterUpdatedForSummonEmail) {
          await saveBlotterUpdate(selectedBlotter._id, updateData);
          blotterWasSaved = true;
          setBlotterUpdatedForSummonEmail(true);
        }
        const emailResponse = await adminAPI.sendSubpoenaEmail(selectedBlotter.caseNumber, {
          subject: subpoenaSubject,
          body: subpoenaBody,
          defendantEmail: defendantEmail.trim(),
          recipientType: 'defendant'
        });
        if (!emailResponse.data?.success) {
          message.error(emailResponse.data?.message || 'The blotter was updated, but the summon email could not be sent');
          return;
        }
        if (emailResponse.data?.data?.documentArchived === false) {
          message.warning(`Summon sent to ${defendantEmail.trim()} and saved under Sent Documents, but its downloadable archive could not be uploaded.`);
        } else {
          message.success(`Blotter updated and summon sent to ${defendantEmail.trim()}`);
        }
      } else {
        await saveBlotterUpdate(selectedBlotter._id, updateData);
        message.success('Blotter status updated successfully');
      }
      setUpdateModalVisible(false);
      loadBlotters();
      if (filterType === 'ongoing') {
        loadPangkatBlotterCount();
      } else if (filterType === 'lupon') {
        loadOngoingBlotterCount();
      }
    } catch (error) {
      console.error('Update error:', error);
      const errorMessage = error.response?.data?.message || error.message;
      message.error(
        shouldSendSummonEmail && blotterWasSaved
          ? `Blotter update was saved, but the summon email failed: ${errorMessage || 'Unknown email error'}`
          : errorMessage || 'Failed to update blotter status'
      );
    } finally {
      setUpdateLoading(false);
      setSendSummonLoading(false);
    }
  };

  const handleModalCancel = () => {
    if (blotterUpdatedForSummonEmail) {
      loadBlotters();
    }
    setUpdateModalVisible(false);
    setSelectedBlotter(null);
    setResolutionStatus(null);
    setDocumentation('');
    setMediationDate(null);
    setMediationTime(null);
    setScheduledMediationNumber(null);
    setPangkatMembers({ member1: '', member2: '', member3: '' });
    defendantSearchRequestIdRef.current += 1;
    setDefendantOptions([]);
    setDefendantSearchQuery('');
    setDefendantSearchPerformed(false);
    setDefendantSearchLoading(false);
    setSelectedDefendant(null);
    setIsManualDefendantEntry(false);
    setManualDefendantInfo({
      firstName: '',
      lastName: '',
      address: '',
      phoneNumber: '',
      relationship: ''
    });
    setDefendantAccountResolution(null);
    setSubpoenaSubject('');
    setSubpoenaBody('');
    setComplainantEmail('');
    setDefendantEmail('');
    setDocumentEmailRecipients([]);
    setSendDocumentLoading(false);
    setSendSummonLoading(false);
    setBlotterUpdatedForSummonEmail(false);
    setSelectedLetterTemplate('subpoena');
  };

  const handleDeleteBlotter = (record) => {
    Modal.confirm({
      title: 'Delete Blotter',
      content: `Are you sure you want to delete case ${record.caseNumber}? This action cannot be undone.`,
      width: 900,
      okText: 'Delete',
      okType: 'danger',
      cancelText: 'Cancel',
      onOk: async () => {
        try {
          await adminAPI.deleteBlotter(record._id);
          message.success('Blotter deleted successfully');
          loadBlotters();
        } catch (error) {
          console.error('Delete blotter error:', error);
          const errorMessage = error.response?.data?.message || 'Failed to delete blotter';
          message.error(errorMessage);
        }
      }
    });
  };

  const getStatusColor = (status) => {
    const colors = {
      new: 'purple',
      ongoing: 'processing',
      'ongoing-no-mediation': 'processing',
      'ongoing-2nd': 'processing',
      'ongoing-3rd': 'processing',
      'no-show': 'error',
      resolved: 'success',
      'certificate-action': 'purple',
      recorded: 'green'
    };
    return colors[status] || 'default';
  };

  const getStatusLabel = (status) => {
    const labels = {
      new: 'New',
      ongoing: 'Ongoing',
      'ongoing-no-mediation': 'Ongoing',
      'ongoing-2nd': 'Ongoing',
      'ongoing-3rd': 'Ongoing',
      'no-show': 'No Show',
      resolved: 'Resolved',
      'certificate-action': 'Certificate to File Action',
      recorded: 'Record Purposes Only'
    };
    return labels[status] || status;
  };

  const getDaysOpen = (record) => {
    const createdAt = moment(record.dateCreated || record.createdAt);
    if (!createdAt.isValid()) {
      return null;
    }

    const closedStatuses = ['no-show', 'resolved', 'certificate-action', 'recorded', 'lupon'];
    const endDate = closedStatuses.includes(record.status)
      ? moment(record.resolvedAt || record.updatedAt || createdAt)
      : moment();

    return Math.max(0, endDate.diff(createdAt, 'days'));
  };

  let columns = [
    {
      title: 'Case Number',
      dataIndex: 'caseNumber',
      key: 'caseNumber',
      width: 120,
      sorter: (a, b) => a.caseNumber.localeCompare(b.caseNumber),
    },
    {
      title: 'Complainant',
      dataIndex: 'complainant',
      key: 'complainant',
      width: 150,
      render: (text, record) => {
        if (record.isAnonymous) return 'Anonymous';

        const resident = record.complainantUser || record.sourceComplaint?.user;
        return (
          <Space size={4}>
            <span>{text}</span>
            <VerifiedBadge user={resident} />
            {resident?._id && (
              <Button
                type="text"
                size="small"
                title="View complainant details"
                aria-label={`View details for complainant ${text}`}
                icon={<InfoCircleOutlined />}
                onClick={() => handleOpenResidentDetails(resident)}
              />
            )}
          </Space>
        );
      },
    },
    {
      title: 'Respondent',
      dataIndex: 'respondent',
      key: 'respondent',
      width: 150,
      render: (text, record) => {
        if (record.isAnonymous) return 'Unspecified';

        const resident = record.defendantUser;
        return (
          <Space size={4}>
            <span>{text}</span>
            <VerifiedBadge user={resident} />
            {resident?._id && (
              <Button
                type="text"
                size="small"
                title="View respondent details"
                aria-label={`View details for respondent ${text}`}
                icon={<InfoCircleOutlined />}
                onClick={() => handleOpenResidentDetails(resident)}
              />
            )}
          </Space>
        );
      },
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (status, record) => (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <Tag color={getStatusColor(status)}>
            {getStatusLabel(status)}
          </Tag>
          {record.isAnonymous && <Tag color="orange">Anonymous</Tag>}
        </div>
      ),
      filters: [
        { text: 'New', value: 'new' },
        { text: 'Ongoing', value: 'ongoing' },
        { text: 'No Show', value: 'no-show' },
        { text: 'Resolved', value: 'resolved' },
        { text: 'Certificate to File Action', value: 'certificate-action' },
        { text: 'Record Purposes Only', value: 'recorded' },
        { text: 'Pangkat Tagapagkasundo', value: 'lupon' },
      ],
      onFilter: (value, record) => value === 'ongoing'
        ? ['ongoing', 'ongoing-no-mediation', 'ongoing-2nd', 'ongoing-3rd'].includes(record.status)
        : record.status === value,
    },
    {
      title: 'Date Created',
      dataIndex: 'dateCreated',
      key: 'dateCreated',
      width: 120,
      render: (_, record) => moment(record.dateCreated || record.createdAt).format('MMM DD, YYYY'),
      sorter: (a, b) => moment(a.dateCreated || a.createdAt).unix() - moment(b.dateCreated || b.createdAt).unix(),
    },
    {
      title: 'Days Open',
      key: 'daysOpen',
      width: 100,
      render: (_, record) => {
        const daysOpen = getDaysOpen(record);
        return daysOpen === null ? 'N/A' : `${daysOpen} ${daysOpen === 1 ? 'day' : 'days'}`;
      },
      sorter: (a, b) => (getDaysOpen(a) ?? -1) - (getDaysOpen(b) ?? -1),
    },
    {
      title: 'Days Since 1st Mediation',
      key: 'daysSinceFirstMediation',
      width: 170,
      render: (_, record) => {
        const days = getDaysSinceFirstMediation(record);
        return (
          <Space direction="vertical" size={4}>
            <Text>{formatDaysSinceFirstMediation(days)}</Text>
            {isPangkatReferralDue(days) && (
              <Tag color="red">Endorse to Pangkat Tagapagkasundo</Tag>
            )}
          </Space>
        );
      },
      sorter: (a, b) => (getDaysSinceFirstMediation(a) ?? Number.MAX_SAFE_INTEGER)
        - (getDaysSinceFirstMediation(b) ?? Number.MAX_SAFE_INTEGER),
    },
    {
      title: 'Filing Purpose',
      key: 'filingPurpose',
      width: 170,
      render: (_, record) => {
        const label = getBlotterFilingPurposeLabel(record);
        const color = label === 'KP Mediation'
          ? 'purple'
          : label === 'Record Purposes Only'
            ? 'green'
            : 'default';
        return <Tag color={color}>{label}</Tag>;
      },
      filters: [
        { text: 'KP Mediation', value: 'KP Mediation' },
        { text: 'Record Purposes Only', value: 'Record Purposes Only' },
        { text: 'Not Recorded', value: 'Not Recorded' }
      ],
      onFilter: (value, record) => getBlotterFilingPurposeLabel(record) === value
    },
    {
      title: 'Action',
      key: 'action',
      width: 220,
      render: (_, record) => (
        <Space size="small">
          <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => handleViewClick(record)}>View</Button>
          {filterType === 'all' && (
            <Button
              type="link"
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => handleDeleteBlotter(record)}
            >
              Delete
            </Button>
          )}
        </Space>
      ),
    },
  ];

  if (['closed', 'no-show', 'resolved', 'certificate-action', 'record-purpose'].includes(filterType)) {
    columns = columns.filter((column) => column.key !== 'daysOpen');
  }

  if (filterType === 'recently-deleted') {
    columns.splice(5, 0, {
      title: 'Deleted On',
      dataIndex: 'deletedAt',
      key: 'deletedAt',
      width: 140,
      render: (date) => date ? moment(date).format('MMM DD, YYYY HH:mm') : 'N/A',
      sorter: (a, b) => moment(a.deletedAt).unix() - moment(b.deletedAt).unix(),
    });
  }

  const getStats = () => {
    const source = blotters;
    const now = moment();

    const isPendingActionStatus = (status) => [
      'new',
      'ongoing',
      'ongoing-no-mediation',
      'ongoing-2nd',
      'ongoing-3rd',
      'lupon'
    ].includes(status);

    const total = source.length;
    const thisMonth = source.filter((item) => {
      const createdAt = item.dateCreated || item.createdAt;
      return createdAt ? moment(createdAt).isSame(now, 'month') : false;
    }).length;
    const pendingActions = source.filter((item) => isPendingActionStatus(item.status)).length;
    const resolved = source.filter((item) => item.status === 'resolved').length;

    return {
      total,
      thisMonth,
      pendingActions,
      resolved
    };
  };

  const stats = getStats();
  const hideCountersForFilterTypes = [
    'new',
    'anonymous',
    'ongoing',
    'ongoing-no-mediation',
    'ongoing-new',
    'ongoing-2nd',
    'ongoing-3rd',
    'no-show',
    'resolved',
    'certificate-action',
    'record-purpose',
    'lupon'
  ];
  const shouldShowCounters = !hideCountersForFilterTypes.includes(filterType);

  const documentGenerationSection = (
    <>
      <Divider orientation="left">Document Generation</Divider>
      <Card size="small" title="Generate Document" style={{ marginBottom: 16 }}>
        <Text type="secondary">
          Choose any active template saved in Documents. You can edit the content and drag saved signatures before printing or sending.
        </Text>
        <Space wrap style={{ display: 'flex', marginTop: 16 }}>
          <Select
            value={selectedLetterTemplate}
            options={documentTemplateOptions}
            onChange={(templateKey) => {
              setSelectedLetterTemplate(templateKey);
              setSubpoenaSubject('');
              setSubpoenaBody('');
              setDocumentEmailRecipients([]);
            }}
            style={{ minWidth: 280 }}
            disabled={sendDocumentLoading || blotterUpdatedForSummonEmail}
          />
          <Button
            type="primary"
            icon={<FileTextOutlined />}
            onClick={() => generateDocumentDraft(selectedLetterTemplate)}
            disabled={
              !isSelectedDocumentTemplateAvailable
              || updateLoading
              || sendDocumentLoading
              || blotterUpdatedForSummonEmail
            }
          >
            Generate Document
          </Button>
          <KPFormsInfoButton />
          <Text type="secondary">
            Template: {documentTemplates[selectedLetterTemplate]?.name || documentTemplateOptions.find((option) => option.value === selectedLetterTemplate)?.label}
          </Text>
        </Space>

        {(subpoenaSubject || subpoenaBody) ? (
          <>
            <Form.Item label="Document Subject" style={{ marginTop: 16 }}>
              <Input
                value={subpoenaSubject}
                onChange={(event) => setSubpoenaSubject(event.target.value)}
                maxLength={200}
                disabled={sendDocumentLoading}
              />
            </Form.Item>
            <Form.Item label="Document Content">
              <div
                className="signature-overlay-canvas signature-overlay-editor summon-signature-editor"
                style={{
                  border: '1px solid #d9d9d9',
                  borderRadius: 8,
                  overflow: 'visible'
                }}
                onPointerDownCapture={handleSummonSignaturePointerDown}
                onPointerMoveCapture={handleSummonSignaturePointerMove}
                onPointerUpCapture={finishSummonSignatureDrag}
                onPointerCancelCapture={finishSummonSignatureDrag}
              >
                <ReactQuill
                  ref={subpoenaBodyEditorRef}
                  theme="snow"
                  value={subpoenaBody}
                  onChange={setSubpoenaBody}
                  modules={{ toolbar: RICH_TEXT_TOOLBAR }}
                  formats={RICH_TEXT_FORMATS}
                  style={{ minHeight: 280, background: '#fff' }}
                />
              </div>
              <Text type="secondary" style={{ display: 'block', marginTop: 6 }}>
                Drag saved signatures in the preview to position them in the document.
              </Text>
            </Form.Item>
            <Form.Item
              label="Send to"
              help="Select the complainant, respondent, or both. Sent copies are recorded under Sent Documents."
            >
              <Checkbox.Group
                options={[
                  { label: 'Complainant', value: 'complainant' },
                  { label: 'Respondent', value: 'defendant' }
                ]}
                value={documentEmailRecipients}
                onChange={setDocumentEmailRecipients}
                disabled={sendDocumentLoading}
              />
            </Form.Item>
            {documentEmailRecipients.includes('complainant') && (
              <Form.Item label="Complainant Email" required>
                <Input
                  type="email"
                  value={complainantEmail}
                  onChange={(event) => setComplainantEmail(event.target.value)}
                  placeholder="Enter complainant email address"
                  disabled={sendDocumentLoading}
                />
              </Form.Item>
            )}
            {documentEmailRecipients.includes('defendant') && (
              <Form.Item label="Respondent Email" required>
                <Input
                  type="email"
                  value={defendantEmail}
                  onChange={(event) => setDefendantEmail(event.target.value)}
                  placeholder="Enter respondent email address"
                  disabled={sendDocumentLoading}
                />
              </Form.Item>
            )}
            <Space wrap>
              <Button
                icon={<PrinterOutlined />}
                onClick={() => handlePrintDocument({
                  blotter: selectedBlotter,
                  documentType: selectedLetterTemplate,
                  subject: subpoenaSubject,
                  body: subpoenaBody
                })}
                disabled={
                  !isSelectedDocumentTemplateAvailable
                  || !subpoenaSubject.trim()
                  || !subpoenaBody.trim()
                  || sendDocumentLoading
                }
              >
                Print Document
              </Button>
              <Button
                type="primary"
                icon={<MailOutlined />}
                onClick={handleSendGeneratedDocumentEmail}
                loading={sendDocumentLoading}
                disabled={
                  !subpoenaSubject.trim()
                  || !subpoenaBody.trim()
                  || !isSelectedDocumentTemplateAvailable
                  || documentEmailRecipients.length === 0
                  || documentEmailRecipients.some((recipientType) => (
                    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
                      recipientType === 'complainant'
                        ? complainantEmail.trim()
                        : defendantEmail.trim()
                    )
                  ))
                }
              >
                Send Document
              </Button>
              {selectedLetterTemplate === 'subpoena'
                && isNewAppSubmission
                && resolutionStatus === 'ongoing'
                && (
                  <Button
                    icon={<MailOutlined />}
                    loading={sendSummonLoading}
                    onClick={() => handleUpdateSubmit({ sendSummonEmail: true })}
                    disabled={
                      !subpoenaSubject.trim()
                      || !subpoenaBody.trim()
                      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(defendantEmail.trim())
                      || (!selectedDefendant && !defendantAccountResolution)
                    }
                  >
                    {blotterUpdatedForSummonEmail ? 'Retry Send Summon' : 'Update & Send Summon'}
                  </Button>
                )}
            </Space>
          </>
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Choose a template and generate a document to review and edit it here."
            style={{ marginTop: 16 }}
          />
        )}
      </Card>
    </>
  );
  const documentationSection = (
    <Form.Item
      label={<Text strong>
        {resolutionStatus === 'recorded' ? "Barangay Secretary's Documentation" : 'Documentation / Case Notes'}
      </Text>}
      required
    >
      <Input.TextArea
        rows={4}
        placeholder={resolutionStatus === 'recorded'
          ? "Enter the Barangay Secretary's notes for this record."
          : 'Enter staff notes about this case. Notes are saved to Notes History.'}
        value={documentation}
        disabled={blotterUpdatedForSummonEmail}
        onChange={(e) => setDocumentation(e.target.value)}
      />
    </Form.Item>
  );
  const attachDefendantSection = isNewAppSubmission && resolutionStatus === 'ongoing' && (
    <>
      <Divider orientation="left">Attach Defendant Account</Divider>
      <Card
        size="small"
        title="Complainant-supplied Respondent/Defendant Details"
        style={{ marginBottom: 12 }}
      >
        <Row gutter={[12, 12]}>
          {[
            ['Name', selectedBlotter.respondentName || selectedBlotter.respondent || 'Not provided'],
            ['Address', selectedBlotter.respondentAddress || 'Not provided'],
            ['Contact number', selectedBlotter.respondentContactNumber || 'Not provided'],
            ['Email address', selectedBlotter.respondentEmail || 'Not provided']
          ].map(([label, value]) => (
            <Col xs={24} sm={12} key={label}>
              <div style={{
                height: '100%',
                minWidth: 0,
                padding: 10,
                border: '1px solid #f0f0f0',
                borderRadius: 6,
                backgroundColor: '#fafafa'
              }}>
                <Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                  {label}
                </Text>
                <Text style={{ display: 'block', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  {value}
                </Text>
              </div>
            </Col>
          ))}
        </Row>
      </Card>
      <Alert
        type="warning"
        showIcon
        message="Please match the information you've searched from the supplied information of the complainant to make sure we are attaching the correct Respondent/Defendant."
        style={{ marginBottom: 12 }}
      />
      {isManualDefendantEntry ? (
        <Card
          size="small"
          style={{ marginBottom: 12, backgroundColor: '#f6ffed', borderColor: '#b7eb8f' }}
          title="Enter Defendant Information"
          extra={(
            <Button
              htmlType="button"
              size="small"
              disabled={blotterUpdatedForSummonEmail}
              onClick={handleReturnToDefendantSearch}
            >
              Search for an account instead
            </Button>
          )}
        >
          <Row gutter={[16, 0]}>
            <Col xs={24} sm={12}>
              <Form.Item label="First Name" required>
                <Input
                  maxLength={100}
                  value={manualDefendantInfo.firstName}
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(event) => setManualDefendantInfo((currentInfo) => ({
                    ...currentInfo,
                    firstName: event.target.value
                  }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Last Name" required>
                <Input
                  maxLength={100}
                  value={manualDefendantInfo.lastName}
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(event) => setManualDefendantInfo((currentInfo) => ({
                    ...currentInfo,
                    lastName: event.target.value
                  }))}
                />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="Address" required>
                <Input.TextArea
                  rows={2}
                  maxLength={500}
                  value={manualDefendantInfo.address}
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(event) => setManualDefendantInfo((currentInfo) => ({
                    ...currentInfo,
                    address: event.target.value
                  }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Contact Number (optional)">
                <Input
                  type="tel"
                  maxLength={40}
                  value={manualDefendantInfo.phoneNumber}
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(event) => setManualDefendantInfo((currentInfo) => ({
                    ...currentInfo,
                    phoneNumber: event.target.value
                  }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Relationship" required>
                <Input
                  maxLength={150}
                  value={manualDefendantInfo.relationship}
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(event) => setManualDefendantInfo((currentInfo) => ({
                    ...currentInfo,
                    relationship: event.target.value
                  }))}
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>
      ) : (
        <>
          <Form.Item
            label={<Text strong>Search Defendant</Text>}
            required
            help="Enter at least 2 characters, then press Enter or click Search to view matching accounts."
          >
            <Input.Search
              allowClear
              enterButton="Search"
              disabled={blotterUpdatedForSummonEmail}
              loading={defendantSearchLoading}
              placeholder="Search by name, email, or phone number"
              value={defendantSearchQuery}
              onChange={(event) => {
                defendantSearchRequestIdRef.current += 1;
                setDefendantSearchQuery(event.target.value);
                setDefendantOptions([]);
                setDefendantSearchPerformed(false);
                setDefendantSearchLoading(false);
                setDefendantAccountResolution(null);
              }}
              onSearch={handleDefendantSearch}
            />
          </Form.Item>
          {defendantSearchPerformed && !defendantSearchLoading && (
            defendantOptions.length > 0 ? (
              <div style={{ maxHeight: 360, overflowY: 'auto', paddingRight: 4, marginBottom: 12 }}>
                <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                  {defendantOptions.length} matching account{defendantOptions.length === 1 ? '' : 's'}
                </Text>
                {defendantOptions.map((user) => {
                  const isAttached = selectedDefendant?._id === user._id;
                  const name = [user.firstName, user.middleName, user.lastName].filter(Boolean).join(' ')
                    || getUserDisplayName(user)
                    || 'Unnamed account';
                  const accountDetails = [
                    ['Address', formatAddress(user.address) || 'Not provided'],
                    ['Email address', user.email || 'Not provided'],
                    ['Phone number', user.phoneNumber || 'Not provided']
                  ];

                  return (
                    <Card key={user._id} size="small" style={{ marginBottom: 8 }}>
                      <Row gutter={[12, 8]} align="middle">
                        <Col xs={24} md={18}>
                          <Text strong>{name}</Text>
                          <VerifiedBadge user={user} />
                          <Row gutter={[12, 8]} style={{ marginTop: 8 }}>
                            {accountDetails.map(([label, value]) => (
                              <Col xs={24} sm={12} key={label}>
                                <Text type="secondary" style={{ display: 'block' }}>{label}</Text>
                                <Text style={{ display: 'block', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                  {value}
                                </Text>
                              </Col>
                            ))}
                          </Row>
                        </Col>
                        <Col xs={24} md={6}>
                          <Button
                            type={isAttached ? 'default' : 'primary'}
                            block
                            disabled={isAttached || blotterUpdatedForSummonEmail}
                            onClick={() => handleSelectDefendant(user._id)}
                          >
                            {isAttached ? 'Attached' : 'Attach Account'}
                          </Button>
                        </Col>
                      </Row>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Empty description="No matching accounts found" style={{ margin: '16px 0' }} />
            )
          )}
          {(defendantSearchPerformed || defendantAccountResolution)
            && !selectedDefendant
            && !selectedBlotter?.defendantUser && (
              <Card size="small" style={{ marginBottom: 12, backgroundColor: '#fafafa' }}>
                <Radio.Group
                  value={defendantAccountResolution || undefined}
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(event) => setDefendantAccountResolution(event.target.value)}
                >
                  <Space direction="vertical">
                    <Radio value="no-matching-account">No matching account found</Radio>
                    <Text type="secondary" style={{ marginLeft: 24 }}>
                      Continue without linking a defendant account. The complainant-supplied respondent details remain on the blotter.
                    </Text>
                    <Radio value="complainant-supplied-info">Use the information supplied by the Complainant</Radio>
                    <Text type="secondary" style={{ marginLeft: 24 }}>
                      Use the submitted respondent name, address, contact, and email without linking or sending a defendant-account notification.
                    </Text>
                  </Space>
                </Radio.Group>
              </Card>
            )}
          <Divider plain>Or</Divider>
          <Button
            htmlType="button"
            block
            disabled={blotterUpdatedForSummonEmail}
            onClick={handleEnterManualDefendant}
          >
            No account found? Enter Defendant Information manually
          </Button>
        </>
      )}
      {selectedDefendant && (
        <Card
          size="small"
          style={{ marginBottom: 12, backgroundColor: '#f6ffed', borderColor: '#b7eb8f' }}
          title={(
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckOutlined style={{ color: '#52c41a' }} />
              <Text strong>Defendant Selected</Text>
              <Tag color="green" style={{ marginLeft: 8 }}>Attached</Tag>
            </div>
          )}
        >
          <Text>
            {getUserDisplayName(selectedDefendant)}
            <VerifiedBadge user={selectedDefendant} />
          </Text>
          <br />
          <Text type="secondary">{selectedDefendant.email || 'No email on account'}</Text>
          <br />
          <Button
            size="small"
            style={{ marginTop: 8 }}
            onClick={() => {
              setSelectedDefendant(null);
              setDefendantEmail('');
              setDefendantAccountResolution(null);
            }}
          >
            Clear Selection
          </Button>
        </Card>
      )}
    </>
  );

  return (
    <div style={{ padding: '24px' }}>
      {filterType === 'recently-deleted' && (
        <Alert
          type="warning"
          showIcon
          message="Retention Notice"
          description="Blotters that are 31 days old and up will be permanently deleted."
          style={{ marginBottom: 24 }}
        />
      )}

      {shouldShowCounters && (
        <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Total Blotters"
                value={stats.total}
                prefix={<FileTextOutlined />}
                valueStyle={{ color: '#7367ff' }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="This Month"
                value={stats.thisMonth}
                prefix={<FileTextOutlined />}
                valueStyle={{ color: '#52c41a' }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card>
              <Statistic
                title="Pending Actions"
                value={stats.pendingActions}
                prefix={<FileTextOutlined />}
                valueStyle={{ color: '#faad14' }}
              />
            </Card>
          </Col>
          {filterType !== 'ongoing' && (
            <Col xs={24} sm={12} md={6}>
              <Card>
                <Statistic
                  title="Resolved"
                  value={stats.resolved}
                  prefix={<FileTextOutlined />}
                  valueStyle={{ color: '#389e0d' }}
                />
              </Card>
            </Col>
          )}
        </Row>
      )}

      {(filterType === 'ongoing' || filterType === 'lupon') && (
        <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
          <Col xs={24} sm={12} md={6}>
            <Card
              hoverable
              title="Ongoing Blotters"
              role="button"
              tabIndex={0}
              style={{ backgroundColor: '#f6ffed', borderColor: '#b7eb8f' }}
              onClick={() => navigate('/blotters/ongoing')}
              onKeyDown={(event) => handleTileKeyDown(event, '/blotters/ongoing')}
            >
              <Statistic
                title="Ongoing Blotters"
                value={ongoingBlotterCount}
                prefix={<FileTextOutlined />}
                valueStyle={{ color: '#15803d' }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Card
              hoverable
              title="Endorsed to Pangkat Tagapagkasundo"
              role="button"
              tabIndex={0}
              style={{ backgroundColor: '#fff1f0', borderColor: '#ffa39e' }}
              onClick={() => navigate('/blotters/ongoing/pangkat')}
              onKeyDown={(event) => handleTileKeyDown(event, '/blotters/ongoing/pangkat')}
            >
              <Statistic
                title="Endorsed Blotters"
                value={filterType === 'lupon' ? stats.total : pangkatBlotterCount}
                prefix={<FileTextOutlined />}
                valueStyle={{ color: '#ea580c' }}
              />
            </Card>
          </Col>
        </Row>
      )}

      <Card
        title="Blotter Records"
        extra={
          <Space>
            <Button icon={<DownloadOutlined />}>Export</Button>
            <Button icon={<PrinterOutlined />}>Print</Button>
          </Space>
        }
        style={{ marginBottom: 24 }}
      >
        <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
          <Col xs={24} sm={12} md={6}>
            <Input
              placeholder="Search case number, complainant..."
              prefix={<SearchOutlined />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <RangePicker
              style={{ width: '100%' }}
              onChange={(dates) => setSelectedDateRange(dates)}
              placeholder={['Start Date', 'End Date']}
            />
          </Col>
          <Col xs={24} sm={12} md={6}>
            <Button 
              icon={<FilterOutlined />}
              onClick={() => {
                setSearchText('');
                setSelectedDateRange(null);
              }}
              block
            >
              Clear Filters
            </Button>
          </Col>
        </Row>

        {filteredBlotters.length > 0 ? (
          <Table
            key={filterType}
            columns={columns}
            dataSource={filteredBlotters.map((item, index) => ({ ...item, key: index }))}
            loading={loading}
            pagination={{ pageSize: 10 }}
            scroll={{ x: 1200 }}
          />
        ) : (
          <Empty 
            description={searchText || selectedDateRange ? "No blotters found" : "No blotter records yet"}
            style={{ marginTop: '48px' }}
          />
        )}
      </Card>

      {/* Update Blotter Modal */}
      <Modal
        title="Update Blotter Status"
        visible={updateModalVisible}
        onCancel={handleModalCancel}
        footer={null}
        width={900}
      >
        {selectedBlotter && (
          <div>
            <Card size="small" style={{ marginBottom: 16, backgroundColor: '#f0f2f5' }}>
              <Row gutter={16}>
                <Col span={12}>
                  <Text strong>Case Number:</Text>
                  <br />
                  <Text>{selectedBlotter.caseNumber}</Text>
                </Col>
                <Col span={12}>
                  <Text strong>Complainant:</Text>
                  <br />
                  <Text>
                    {selectedBlotter.complainant}
                    {!selectedBlotter.isAnonymous && (
                      <VerifiedBadge user={selectedBlotter.complainantUser || selectedBlotter.sourceComplaint?.user} />
                    )}
                  </Text>
                </Col>
              </Row>
            </Card>

            <Form layout="vertical">
              <Form.Item label={<Text strong>{isInitialScheduleUpdate ? 'Select Action' : 'Is the issue resolved?'}</Text>} required>
                {isLegacyAppFilingPurposeUnknown && (
                  <Alert
                    type="warning"
                    showIcon
                    message="Filing purpose was not recorded for this older app blotter."
                    description="Choose the action that matches the submitted application. Your selection will be saved for future updates."
                    style={{ marginBottom: 12 }}
                  />
                )}
                <Radio.Group 
                  value={resolutionStatus} 
                  disabled={blotterUpdatedForSummonEmail}
                  onChange={(e) => {
                    setResolutionStatus(e.target.value);
                    setMediationDate(null);
                    setMediationTime(null);
                    setScheduledMediationNumber(null);
                  }}
                  style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
                >
                  {isInitialScheduleUpdate ? (
                    isLegacyAppFilingPurposeUnknown ? (
                      <>
                        <Radio value="ongoing">
                          <Text>Schedule Mediation</Text>
                        </Radio>
                        <Radio value="ongoing-no-mediation">
                          <Text>Schedule a Visit</Text>
                        </Radio>
                      </>
                    ) : !isKpMediationBlotter ? (
                      <>
                        <Radio value="ongoing-no-mediation">
                          <Text>Schedule a Visit</Text>
                        </Radio>
                        {isRecordPurposeAppBlotter && (
                          <Radio value="recorded">
                            <Text>Record Blotter</Text>
                          </Radio>
                        )}
                      </>
                    ) : (
                      <Radio value={isKpMediationBlotter ? 'ongoing' : 'ongoing-no-mediation'}>
                        <Text>{isKpMediationBlotter ? 'Schedule Mediation' : 'Schedule a Visit'}</Text>
                      </Radio>
                    )
                  ) : isOngoingSection && isKpMediationBlotter ? (
                    <>
                      <Radio value="resolved">
                        <Text>Resolved</Text>
                      </Radio>
                      {selectedBlotter?.status !== 'lupon' && (
                        <Radio value={getNextMediationStatus()}>
                          <Text>{getNextMediationLabel()}</Text>
                        </Radio>
                      )}
                      <Radio value="no-show">
                        <Text>No Show</Text>
                      </Radio>
                      {selectedBlotter?.status === 'lupon' && (
                        <Radio value="certificate-action">
                          <Text>Certificate to File Action</Text>
                        </Radio>
                      )}
                      {selectedBlotter?.status !== 'lupon' && (
                        <Radio value="lupon">
                          <Text>Referral to Pangkat Tagapagkasundo</Text>
                        </Radio>
                      )}
                    </>
                  ) : isOngoingSection ? (
                    <>
                      <Radio value="resolved">
                        <Text>Resolved</Text>
                      </Radio>
                      <Radio value="ongoing-no-mediation">
                        <Text>Unresolved - Schedule another visit</Text>
                      </Radio>
                    </>
                  ) : (
                    <>
                      <Radio value="resolved">
                        <Text>Resolved</Text>
                      </Radio>
                      {selectedBlotter?.status !== 'lupon' && (
                        <Radio value={getNextMediationStatus()}>
                          <Text>{getNextMediationLabel()}</Text>
                        </Radio>
                      )}
                      <Radio value="no-show">
                        <Text>No Show</Text>
                      </Radio>
                      {selectedBlotter?.status === 'lupon' && (
                        <Radio value="certificate-action">
                          <Text>Certificate to File Action</Text>
                        </Radio>
                      )}
                      {selectedBlotter?.status !== 'lupon' && (
                        <Radio value="lupon">
                          <Text>Referral to Pangkat Tagapagkasundo</Text>
                        </Radio>
                      )}
                    </>
                  )}
                </Radio.Group>
              </Form.Item>

              {!isInitialScheduleUpdate && documentGenerationSection}

              {resolutionStatus === 'lupon' && (
                <>
                  <Form.Item label="Pangkat Member 1" required>
                    <Input
                      value={pangkatMembers.member1}
                      onChange={(event) => setPangkatMembers((current) => ({ ...current, member1: event.target.value }))}
                      placeholder="Full name"
                    />
                  </Form.Item>
                  <Form.Item label="Pangkat Member 2" required>
                    <Input
                      value={pangkatMembers.member2}
                      onChange={(event) => setPangkatMembers((current) => ({ ...current, member2: event.target.value }))}
                      placeholder="Full name"
                    />
                  </Form.Item>
                  <Form.Item label="Pangkat Member 3" required>
                    <Input
                      value={pangkatMembers.member3}
                      onChange={(event) => setPangkatMembers((current) => ({ ...current, member3: event.target.value }))}
                      placeholder="Full name"
                    />
                  </Form.Item>
                </>
              )}

              {!isInitialScheduleUpdate && documentationSection}

              {isInitialScheduleUpdate && !isRecordPurposeAction && attachDefendantSection}

              {(isInitialScheduleUpdate && !isRecordPurposeAction
                ? resolutionStatus
                : (isOngoingRecordVisitUpdate || resolutionStatus === getNextMediationStatus())) && (
                <>
                  <Form.Item label={<Text strong>{isInitialScheduleUpdate || isOngoingRecordVisitUpdate ? getScheduleDateLabel() : getNextMediationScheduleLabel()}</Text>} required>
                    {isNewAppSubmission && isKpMediationBlotter && selectedBlotter?.earliestMediationDate && (
                      <Alert
                        type="info"
                        showIcon
                        message="Complainant's earliest available mediation date"
                        description={moment(selectedBlotter.earliestMediationDate).format('MMMM DD, YYYY')}
                        style={{ marginBottom: 12 }}
                      />
                    )}
                    {scheduledCalendarError && (
                      <Alert
                        type="error"
                        showIcon
                        message={scheduledCalendarError}
                        action={(
                          <Button size="small" onClick={() => setScheduleCalendarRefresh((value) => value + 1)}>
                            Retry
                          </Button>
                        )}
                        style={{ marginBottom: 12 }}
                      />
                    )}
                    <Spin spinning={scheduledCalendarLoading}>
                      <Calendar
                        fullscreen={false}
                        value={scheduleCalendarDate}
                        onPanelChange={(date) => {
                          if (scheduleCalendarDate.format('YYYY-MM') !== date.format('YYYY-MM')) {
                            setMediationDate(null);
                            setMediationTime(null);
                          }
                          setScheduleCalendarDate(date);
                        }}
                        onSelect={(date) => {
                          setMediationDate(moment(date.format('YYYY-MM-DD'), 'YYYY-MM-DD', true));
                          setMediationTime(null);
                          setScheduleCalendarDate(date);
                        }}
                        disabledDate={(date) => (
                          date.format('YYYY-MM-DD') < dayjs().format('YYYY-MM-DD')
                          || Boolean(selectedMediationWindow && (
                            date.isBefore(selectedMediationWindow.start, 'day')
                            || date.isAfter(selectedMediationWindow.end, 'day')
                          ))
                          || blotterUpdatedForSummonEmail
                          || scheduledCalendarLoading
                          || Boolean(scheduledCalendarError)
                          || (
                            resolutionStatus !== 'ongoing-no-mediation'
                            && (bookedMediationSlotsByDate.get(date.format('YYYY-MM-DD'))?.size || 0) >= 2
                          )
                        )}
                        cellRender={(date, info) => {
                          if (info.type !== 'date') return info.originNode;

                          const bookedSlots = bookedMediationSlotsByDate.get(date.format('YYYY-MM-DD')) || new Set();
                          const reservedSlots = [
                            { value: '09:00', label: '9 AM' },
                            { value: '13:00', label: '1 PM' }
                          ].filter((slot) => bookedSlots.has(slot.value));
                          return (
                            <div style={{ display: 'flex', justifyContent: 'center', gap: 2 }}>
                              {reservedSlots.map((slot) => (
                                <div
                                  key={slot.value}
                                  title={`${slot.label} mediation time is reserved`}
                                  style={{
                                    color: '#8c8c8c',
                                    backgroundColor: '#f0f0f0',
                                    borderRadius: 3,
                                    fontSize: 9,
                                    lineHeight: '14px',
                                    padding: '0 3px'
                                  }}
                                >
                                  {slot.label}
                                </div>
                              ))}
                            </div>
                          );
                        }}
                      />
                    </Spin>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Follow-up mediation dates must be within 15 days of the 1st mediation. Gray time labels are already reserved.
                    </Text>
                    {mediationDate && (
                      <Text type="secondary">
                        Selected: {mediationDate.format('YYYY-MM-DD')}
                      </Text>
                    )}
                  </Form.Item>

                  {resolutionStatus !== 'ongoing-no-mediation' && (
                    <Form.Item label={<Text strong>Which mediation schedule is being set for this blotter?</Text>} required>
                      <InputNumber
                        value={scheduledMediationNumber}
                        min={1}
                        precision={0}
                        step={1}
                        disabled={blotterUpdatedForSummonEmail}
                        placeholder="Enter mediation number"
                        onChange={(number) => {
                          setScheduledMediationNumber(number);
                          setMediationDate(null);
                          setMediationTime(null);
                        }}
                        style={{ width: '100%' }}
                      />
                    </Form.Item>
                  )}

                  <Form.Item label={<Text strong>{isInitialScheduleUpdate || isOngoingRecordVisitUpdate ? getScheduleTimeLabel() : 'Mediation Time'}</Text>} required>
                    {resolutionStatus === 'ongoing-no-mediation' ? (
                      <TimePicker
                        format="HH:mm"
                        minuteStep={15}
                        disabled={blotterUpdatedForSummonEmail}
                        onChange={(time) => setMediationTime(time)}
                        disabledHours={() => [0,1,2,3,4,5,6,7,18,19,20,21,22,23]}
                      />
                    ) : (
                      <Radio.Group
                        value={mediationTime?.format('HH:mm')}
                        disabled={blotterUpdatedForSummonEmail}
                        onChange={(event) => setMediationTime(moment(event.target.value, 'HH:mm'))}
                      >
                        <Radio.Button value="09:00" disabled={blotterUpdatedForSummonEmail || selectedBookedMediationSlots.has('09:00')}>
                          9:00 AM
                        </Radio.Button>
                        <Radio.Button value="13:00" disabled={blotterUpdatedForSummonEmail || selectedBookedMediationSlots.has('13:00')}>
                          1:00 PM
                        </Radio.Button>
                      </Radio.Group>
                    )}
                  </Form.Item>
                  {resolutionStatus !== 'ongoing-no-mediation'
                    && mediationDate
                    && selectedBookedMediationSlots.size >= 2 && (
                      <Alert
                        type="warning"
                        showIcon
                        message="Both mediation slots are already booked for this date. Please choose another date."
                        style={{ marginBottom: 16 }}
                      />
                    )}

                </>
              )}

              {isInitialScheduleUpdate && resolutionStatus !== 'recorded' && documentGenerationSection}
              {isInitialScheduleUpdate && resolutionStatus && documentationSection}

              <Form.Item>
                <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
                  <Button onClick={handleModalCancel}>Cancel</Button>
                  <Button 
                    type="primary" 
                    loading={updateLoading}
                    disabled={blotterUpdatedForSummonEmail}
                    onClick={handleUpdateSubmit}
                  >
                    Update
                  </Button>
                </Space>
              </Form.Item>
            </Form>
          </div>
        )}
      </Modal>

      {/* View Blotter Modal */}
      <Modal
        title="View Blotter Details"
        visible={viewModalVisible}
        onCancel={handleViewModalCancel}
        footer={[
          ...(filterType !== 'recently-deleted' && ['resolved', 'no-show', 'certificate-action', 'recorded'].includes(viewBlotter?.status) ? [
            <Button key="print" icon={<PrinterOutlined />} onClick={handlePrintBlotter}>
              Print Blotter
            </Button>,
          ] : []),
          ...(filterType !== 'recently-deleted' && viewBlotter?.status === 'certificate-action' ? [
            <Button key="resend-certificate" icon={<MailOutlined />} onClick={handleOpenCertificateResend}>
              Resend Certificate
            </Button>,
          ] : []),
          ...(filterType !== 'recently-deleted' && !['resolved', 'no-show', 'certificate-action', 'recorded'].includes(viewBlotter?.status) ? [
            <Button key="update" type="primary" icon={<EditOutlined />} onClick={handleUpdateFromView}>
              Update
            </Button>,
          ] : []),
          <Button key="close" onClick={handleViewModalCancel}>
            Close
          </Button>,
        ]}
        width={900}
      >
        {viewBlotter && (
          <div>
            {viewBlotter.status === 'no-show' && (
              <Alert
                type="info"
                showIcon
                message="This blotter is closed because of a no-show."
                description="If the complainant or defendant wishes to reopen the matter, please file a new blotter through the mobile app or with the Barangay Secretary."
                style={{ marginBottom: 24 }}
              />
            )}
            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={12}>
                <Card size="small">
                  <Text strong>Case Number</Text>
                  <br />
                  <Text style={{ fontSize: 16, color: '#7367ff' }}>
                    {viewBlotter.caseNumber}
                  </Text>
                </Card>
              </Col>
              <Col span={12}>
                <Card size="small">
                  <Text strong>Status</Text>
                  <br />
                  <Tag color={getStatusColor(viewBlotter.status)}>
                    {getStatusLabel(viewBlotter.status)}
                  </Tag>
                </Card>
              </Col>
            </Row>

            {viewBlotter.pangkatMembers
              && Object.values(viewBlotter.pangkatMembers).some((name) => typeof name === 'string' && name.trim())
              && (
              <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                <Col span={24}>
                  <Card size="small" title="Pangkat Tagapagkasundo Members">
                    <Text><Text strong>Member 1:</Text> {viewBlotter.pangkatMembers.member1 || 'N/A'}</Text><br />
                    <Text><Text strong>Member 2:</Text> {viewBlotter.pangkatMembers.member2 || 'N/A'}</Text><br />
                    <Text><Text strong>Member 3:</Text> {viewBlotter.pangkatMembers.member3 || 'N/A'}</Text>
                  </Card>
                </Col>
              </Row>
            )}

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={24}>
                <Card size="small">
                  <Text strong>Blotter Title</Text>
                  <br />
                  <Text>
                    {viewBlotter.title
                      || viewBlotter.sourceComplaint?.title
                      || viewBlotter.caseTitle
                      || viewBlotter.blotterTitle
                      || 'N/A'}
                  </Text>
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={8}>
                <Card size="small">
                  <Text strong>Date Created</Text>
                  <br />
                  <Text>{moment(viewBlotter.dateCreated || viewBlotter.createdAt).format('MMMM DD, YYYY')}</Text>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Text strong>Days Open</Text>
                  <br />
                  <Text>{(() => {
                    const daysOpen = getDaysOpen(viewBlotter);
                    return daysOpen === null ? 'N/A' : `${daysOpen} ${daysOpen === 1 ? 'day' : 'days'}`;
                  })()}</Text>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Text strong>Days Since 1st Mediation</Text>
                  <br />
                  {(() => {
                    const days = getDaysSinceFirstMediation(viewBlotter);
                    return (
                      <>
                        <Text>{formatDaysSinceFirstMediation(days)}</Text>
                        {isPangkatReferralDue(days) && (
                          <>
                            <br />
                            <Tag color="red" style={{ marginTop: 8 }}>
                              Endorse to Pangkat Tagapagkasundo
                            </Tag>
                          </>
                        )}
                      </>
                    );
                  })()}
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={12}>
                <Card size="small">
                  <Text strong>Complainant</Text>
                  <br />
                  <Text>
                    {viewBlotter.complainant}
                    {!viewBlotter.isAnonymous && (
                      <VerifiedBadge user={viewBlotter.complainantUser || viewBlotter.sourceComplaint?.user} />
                    )}
                  </Text>
                </Card>
              </Col>
              <Col span={12}>
                <Card size="small">
                  <Text strong>Respondent</Text>
                  <br />
                  <Text>
                    {viewBlotter.respondent}
                    <VerifiedBadge user={viewBlotter.defendantUser} />
                  </Text>
                  {viewBlotter.isDefendantManuallyEntered && (
                    <>
                      <br />
                      <Text strong>Address: </Text>
                      <Text>{viewBlotter.respondentAddress || 'N/A'}</Text>
                      <br />
                      <Text strong>Contact number: </Text>
                      <Text>{viewBlotter.respondentContactNumber || 'N/A'}</Text>
                      <br />
                      <Text strong>Email address: </Text>
                      <Text>{viewBlotter.respondentEmail || 'N/A'}</Text>
                      <br />
                      <Text strong>Relationship: </Text>
                      <Text>{viewBlotter.respondentRelationship || 'N/A'}</Text>
                      {viewBlotter.isDefendantIdentityUnknown && (
                        <>
                          <br />
                          <Text strong>Identifying description: </Text>
                          <Text>{viewBlotter.respondentIdentificationDescription || 'N/A'}</Text>
                        </>
                      )}
                    </>
                  )}
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={24}>
                <Card size="small">
                  <Text strong>Chronological Narrative</Text>
                  <br />
                  <Text style={{ whiteSpace: 'pre-wrap', marginTop: 8, display: 'block' }}>
                    {viewBlotter.description}
                  </Text>
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={12}>
                <Card size="small">
                  <Text strong>Location</Text>
                  <br />
                  <Text>{viewBlotter.location || 'N/A'}</Text>
                </Card>
              </Col>
              <Col span={12}>
                <Card size="small">
                  <Text strong>Category</Text>
                  <br />
                  <Text>{viewBlotter.category || viewBlotter.sourceComplaint?.category || 'N/A'}</Text>
                </Card>
              </Col>
              {viewBlotter.subCategory || viewBlotter.sourceComplaint?.subCategory ? (
                <Col span={24}>
                  <Card size="small">
                    <Text strong>Subcategory</Text>
                    <br />
                    <Text>{viewBlotter.subCategory || viewBlotter.sourceComplaint?.subCategory}</Text>
                  </Card>
                </Col>
              ) : null}
              {viewBlotter.incidentDate || viewBlotter.sourceComplaint?.incidentDate ? (
                <Col span={12}>
                  <Card size="small">
                    <Text strong>Incident Date</Text>
                    <br />
                    <Text>
                      {moment(viewBlotter.incidentDate || viewBlotter.sourceComplaint?.incidentDate).format('MMMM DD, YYYY')}
                    </Text>
                  </Card>
                </Col>
              ) : null}
              {viewBlotter.sourceComplaint || hasRecordedFilingPurpose(viewBlotter) ? (
                <Col span={12}>
                  <Card size="small">
                    <Text strong>Filing Purpose</Text>
                    <br />
                    <Text>
                      {hasRecordedFilingPurpose(viewBlotter)
                        ? isKpMediationRecord(viewBlotter)
                          ? 'KP Mediation / Conciliation'
                          : 'Record Purposes Only'
                        : 'Not recorded; confirm the correct action in Update'}
                    </Text>
                  </Card>
                </Col>
              ) : null}
              {isKpMediationRecord(viewBlotter)
                && (viewBlotter.earliestMediationDate || viewBlotter.sourceComplaint?.earliestMediationDate) ? (
                <Col span={12}>
                  <Card size="small">
                    <Text strong>Earliest Mediation Availability</Text>
                    <br />
                    <Text>
                      {moment(viewBlotter.earliestMediationDate || viewBlotter.sourceComplaint?.earliestMediationDate).format('MMMM DD, YYYY')}
                    </Text>
                  </Card>
                </Col>
              ) : null}
            </Row>

            {(viewBlotter.evidenceIdUrl || viewBlotter.eSignature) && (
              <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                {viewBlotter.evidenceIdUrl && (
                  <Col xs={24} md={12}>
                    <Card size="small" title="Submitted ID">
                      <img
                        src={resolveApiAssetUrl(viewBlotter.evidenceIdUrl)}
                        alt="Submitted identification document"
                        style={{ width: '100%', maxHeight: 240, objectFit: 'contain' }}
                      />
                    </Card>
                  </Col>
                )}
                {viewBlotter.eSignature && (
                  <Col xs={24} md={12}>
                    <Card size="small" title="eSignature">
                      <img src={viewBlotter.eSignature} alt="Resident eSignature" style={{ width: '100%', height: 160, objectFit: 'contain' }} />
                    </Card>
                  </Col>
                )}
              </Row>
            )}

            {viewBlotter.dateOfMeeting && (
              <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                <Col span={12}>
                  <Card size="small">
                    <Space direction="vertical" size={8} style={{ width: '100%' }}>
                      <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                        <Text strong>Scheduled Mediation Date</Text>
                        {!['resolved', 'no-show'].includes(viewBlotter.status) && (
                          <Button
                            size="small"
                            icon={<EditOutlined />}
                            onClick={handleRescheduleClick}
                          >
                            Reschedule
                          </Button>
                        )}
                      </Space>
                      <Text>
                        {moment(viewBlotter.dateOfMeeting).format('MMMM DD, YYYY')}
                        {viewBlotter.mediationTime
                          ? ` at ${moment(viewBlotter.mediationTime, 'HH:mm').format('h:mm A')}`
                          : ''}
                      </Text>
                    </Space>
                  </Card>
                </Col>
              </Row>
            )}

            {viewBlotter.resolution && (
              <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                <Col span={24}>
                  <Card size="small">
                    <Text strong>Resolution</Text>
                    <br />
                    <Text style={{ whiteSpace: 'pre-wrap', marginTop: 8, display: 'block' }}>
                      {viewBlotter.resolution}
                    </Text>
                  </Card>
                </Col>
              </Row>
            )}

            {filterType === 'ongoing' && (
              <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                <Col span={24}>
                  {viewSummonGeneratorVisible ? (
                    <Card
                      size="small"
                      title="Summon Document Generator"
                      extra={(
                        <Button size="small" onClick={() => setViewSummonGeneratorVisible(false)}>
                          Hide Document Generator
                        </Button>
                      )}
                    >
                    <Text type="secondary">
                      Generate, review, print, or email a summon for this blotter. Sent copies are recorded under Sent Documents.
                    </Text>
                    <Space wrap style={{ display: 'flex', marginTop: 16 }}>
                      <Button
                        type="primary"
                        icon={<FileTextOutlined />}
                        onClick={generateViewSummonDraft}
                        disabled={viewSummonSendLoading}
                      >
                        Generate Document
                      </Button>
                      <KPFormsInfoButton />
                      <Text type="secondary">
                        Template: {documentTemplates.subpoena?.name || 'Default Summon Template'}
                      </Text>
                    </Space>

                    {(viewSummonSubject || viewSummonBody) ? (
                      <>
                        <Form.Item label="Summon Subject" style={{ marginTop: 16 }}>
                          <Input
                            value={viewSummonSubject}
                            onChange={(event) => setViewSummonSubject(event.target.value)}
                            maxLength={200}
                            disabled={viewSummonSendLoading}
                          />
                        </Form.Item>
                        <Form.Item
                          label="Defendant Email"
                          help="The email copy will be recorded under Sent Documents and attached to this blotter."
                        >
                          <Input
                            type="email"
                            value={viewSummonRecipientEmail}
                            onChange={(event) => setViewSummonRecipientEmail(event.target.value)}
                            placeholder="Enter defendant email address"
                            disabled={viewSummonSendLoading}
                          />
                        </Form.Item>
                        <Form.Item label="Summon Content">
                          <div
                            className="signature-overlay-canvas signature-overlay-editor summon-signature-editor"
                            style={{
                              border: '1px solid #d9d9d9',
                              borderRadius: 8,
                              overflow: 'visible'
                            }}
                            onPointerDownCapture={handleViewSummonSignaturePointerDown}
                            onPointerMoveCapture={handleViewSummonSignaturePointerMove}
                            onPointerUpCapture={finishViewSummonSignatureDrag}
                            onPointerCancelCapture={finishViewSummonSignatureDrag}
                          >
                            <ReactQuill
                              ref={viewSummonBodyEditorRef}
                              theme="snow"
                              value={viewSummonBody}
                              onChange={setViewSummonBody}
                              modules={{ toolbar: RICH_TEXT_TOOLBAR }}
                              formats={RICH_TEXT_FORMATS}
                              style={{ minHeight: 280, background: '#fff' }}
                            />
                          </div>
                          <Text type="secondary" style={{ display: 'block', marginTop: 6 }}>
                            Drag the saved signature in the preview to align it before printing or sending.
                          </Text>
                        </Form.Item>
                        <Space wrap>
                          <Button
                            icon={<PrinterOutlined />}
                            onClick={() => handlePrintDocument({
                              blotter: viewBlotter,
                              documentType: 'subpoena',
                              subject: viewSummonSubject,
                              body: viewSummonBody
                            })}
                            disabled={!viewSummonSubject.trim() || !viewSummonBody.trim() || viewSummonSendLoading}
                          >
                            Print Summon
                          </Button>
                          <Button
                            type="primary"
                            icon={<MailOutlined />}
                            onClick={handleSendSummonFromView}
                            loading={viewSummonSendLoading}
                            disabled={
                              !viewSummonSubject.trim()
                              || !viewSummonBody.trim()
                              || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(viewSummonRecipientEmail.trim())
                            }
                          >
                            Send Summon
                          </Button>
                        </Space>
                      </>
                    ) : (
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="Generate a summon to review and edit its content here."
                        style={{ marginTop: 16 }}
                      />
                    )}
                    </Card>
                  ) : (
                    <Button
                      icon={<FileTextOutlined />}
                      onClick={() => setViewSummonGeneratorVisible(true)}
                    >
                      Forgot or need to send a document?
                    </Button>
                  )}
                </Col>
              </Row>
            )}

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={24}>
                <Card size="small" title="Generated Documents">
                  {(() => {
                    const generatedDocuments = getBlotterGeneratedDocuments(viewBlotter);

                    if (generatedDocuments.length === 0) {
                      return <Text type="secondary">No generated documents saved for this blotter.</Text>;
                    }

                    return (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                        {generatedDocuments.map((documentItem, index) => {
                          const documentUrl = getAttachmentUrl(documentItem);
                          const documentLabel = documentItem?.filename || documentItem?.subject || `Document ${index + 1}`;
                          const canOpenDocument = Boolean(documentUrl || documentItem?.body);

                          return (
                            <div
                              key={documentItem?._id || documentUrl || index}
                              onClick={() => canOpenDocument && handleSavedDocumentClick(documentItem)}
                              role={canOpenDocument ? 'button' : undefined}
                              tabIndex={canOpenDocument ? 0 : undefined}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  if (canOpenDocument) {
                                    handleSavedDocumentClick(documentItem);
                                  }
                                }
                              }}
                              style={{
                                border: '1px solid #f0f0f0',
                                borderRadius: 8,
                                padding: 12,
                                cursor: canOpenDocument ? 'pointer' : 'default',
                                background: '#fff'
                              }}
                            >
                              <Text strong style={{ display: 'block', marginBottom: 4 }}>
                                {documentLabel}
                              </Text>
                              <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                                {documentItem?.documentType === 'certificate_to_file_action'
                                  ? 'Certificate to File Action'
                                  : documentItem?.documentType === 'subpoena'
                                    ? 'Summon / Mediation Notice'
                                    : documentItem?.documentType || 'Generated document'}
                              </Text>
                              <Tag color="purple" style={{ marginTop: 6, marginInlineEnd: 0 }}>Generated</Tag>
                              {documentItem?.printedAt && (
                                <Tag
                                  color="green"
                                  title="The app opened the print dialog; physical printer output cannot be confirmed."
                                  style={{ marginTop: 6, marginInlineEnd: 0 }}
                                >
                                  Printed
                                </Tag>
                              )}
                              {documentItem?.generatedAt && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                  {moment(documentItem.generatedAt).format('MMMM DD, YYYY hh:mm A')}
                                </Text>
                              )}
                              {documentItem?.printedAt && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                  Printed {moment(documentItem.printedAt).format('MMMM DD, YYYY hh:mm A')}
                                  {documentItem.printCount > 1 ? ` · ${documentItem.printCount} times` : ''}
                                </Text>
                              )}
                              {canOpenDocument && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                  Select to download or open the saved document.
                                </Text>
                              )}
                              <Button
                                size="small"
                                icon={<PrinterOutlined />}
                                disabled={!documentItem?.body}
                                style={{ marginTop: 10 }}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  handlePrintDocument({
                                    blotter: viewBlotter,
                                    documentType: documentItem?.documentType,
                                    subject: documentItem?.subject || documentLabel,
                                    body: documentItem?.body
                                  });
                                }}
                                onKeyDown={(event) => event.stopPropagation()}
                              >
                                Print
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={24}>
                <Card size="small" title="Sent Documents">
                  {(() => {
                    const generatedDocuments = getBlotterSentDocuments(viewBlotter);

                    if (generatedDocuments.length === 0) {
                      return <Text type="secondary">No sent documents recorded for this blotter.</Text>;
                    }

                    return (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                        {generatedDocuments.map((documentItem, index) => {
                          const documentUrl = getAttachmentUrl(documentItem);
                          const documentLabel = documentItem?.filename || documentItem?.subject || `Document ${index + 1}`;
                          const recipientTypes = getSentDocumentRecipientTypes(documentItem, viewBlotter);
                          const canOpenDocument = Boolean(documentUrl || documentItem?.body);
                          const sentAt = documentItem?.sentAt || documentItem?.uploadedAt;

                          return (
                            <div
                              key={documentItem?._id || documentUrl || index}
                              onClick={() => canOpenDocument && handleSavedDocumentClick(documentItem)}
                              role={canOpenDocument ? 'button' : undefined}
                              tabIndex={canOpenDocument ? 0 : undefined}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault();
                                  if (canOpenDocument) {
                                    handleSavedDocumentClick(documentItem);
                                  }
                                }
                              }}
                              style={{
                                border: '1px solid #f0f0f0',
                                borderRadius: 8,
                                padding: 12,
                                cursor: canOpenDocument ? 'pointer' : 'default',
                                background: '#fff'
                              }}
                            >
                              <Text strong style={{ display: 'block', marginBottom: 4 }}>
                                {documentLabel}
                              </Text>
                              <Text type="secondary" style={{ display: 'block', fontSize: 12 }}>
                                {documentItem?.documentType === 'certificate_to_file_action'
                                  ? 'Certificate to File Action'
                                  : documentItem?.documentType || 'document'}
                              </Text>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                                {recipientTypes.length > 0
                                  ? recipientTypes.map((recipientType) => (
                                      <Tag
                                        key={recipientType}
                                        color={recipientType === 'defendant' ? 'purple' : 'magenta'}
                                        style={{ marginInlineEnd: 0 }}
                                      >
                                        Sent to {recipientType === 'defendant' ? 'Defendant' : 'Complainant'}
                                      </Tag>
                                    ))
                                  : <Tag style={{ marginInlineEnd: 0 }}>Recipient not identified</Tag>}
                                {documentItem?.printedAt && (
                                  <Tag
                                    color="green"
                                    title="The app opened the print dialog; physical printer output cannot be confirmed."
                                    style={{ marginInlineEnd: 0 }}
                                  >
                                    Printed
                                  </Tag>
                                )}
                              </div>
                              {sentAt && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                  {moment(sentAt).format('MMMM DD, YYYY hh:mm A')}
                                </Text>
                              )}
                              {!documentUrl && documentItem?.body && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                  Select to download a copy from the saved content.
                                </Text>
                              )}
                              {!documentUrl && !documentItem?.body && (
                                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                                  The email was sent and recorded; no downloadable archive is available.
                                </Text>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </Card>
              </Col>
            </Row>

            <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
              <Col span={24}>
                <Card size="small" title="Attachments">
                  {(() => {
                    const attachments = getBlotterAttachments(viewBlotter);

                    if (attachments.length === 0) {
                      return <Text type="secondary">No attachments uploaded for this blotter.</Text>;
                    }

                    return (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12 }}>
                        {attachments.map((attachment, index) => {
                        const attachmentUrl = getAttachmentUrl(attachment);
                        const videoAttachment = isVideoAttachment(attachment);
                        const documentAttachment = isDocumentAttachment(attachment, attachmentUrl);
                        const attachmentLabel = attachment?.filename || attachment?.originalName || `Attachment ${index + 1}`;

                        return (
                          <div
                            key={attachment?._id || attachmentUrl || index}
                            onClick={() => attachmentUrl && handleAttachmentClick({ ...attachment, url: attachmentUrl })}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                if (attachmentUrl) {
                                  handleAttachmentClick({ ...attachment, url: attachmentUrl });
                                }
                              }
                            }}
                            style={{
                              border: '1px solid #f0f0f0',
                              borderRadius: 8,
                              overflow: 'hidden',
                              cursor: attachmentUrl ? 'pointer' : 'default',
                              background: '#fff'
                            }}
                          >
                            <div style={{ width: '100%', height: 110, backgroundColor: '#fafafa', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              {attachmentUrl ? (
                                videoAttachment ? (
                                  <video
                                    src={attachmentUrl}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                    muted
                                  />
                                ) : documentAttachment ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 12, textAlign: 'center' }}>
                                    <FileTextOutlined style={{ fontSize: 32, color: '#7367ff' }} />
                                    <Text ellipsis style={{ maxWidth: 120 }}>{attachmentLabel}</Text>
                                  </div>
                                ) : (
                                  <img
                                    src={attachmentUrl}
                                    alt={attachmentLabel}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                )
                              ) : (
                                <Text type="secondary">No preview</Text>
                              )}
                            </div>
                            <div style={{ padding: 8 }}>
                              <Text ellipsis={{ tooltip: attachmentLabel }} style={{ fontSize: 12, display: 'block' }}>
                                {attachmentLabel}
                              </Text>
                              <Tag color={videoAttachment ? 'purple' : 'cyan'} style={{ marginTop: 6 }}>
                                {videoAttachment ? 'Video' : 'Photo'}
                              </Tag>
                            </div>
                          </div>
                        );
                        })}
                      </div>
                    );
                  })()}
                </Card>
              </Col>
            </Row>

            <Card size="small" title="Case Documentation & Activity Trail" style={{ marginBottom: 24 }}>
              <Text strong>Barangay Secretary's Documentation</Text>
              {viewNotesHistory.length > 0 ? (
                <Space direction="vertical" size={12} style={{ marginTop: 12, width: '100%' }}>
                  {viewNotesHistory.map((note, index) => {
                    const savedAt = note.savedAt ? moment(note.savedAt) : null;
                    return (
                      <div key={note._id || `${note.savedAt || 'legacy'}-${index}`}>
                        <Text type="secondary">
                          {savedAt?.isValid()
                            ? `Saved ${savedAt.format('MMMM DD, YYYY hh:mm A')}`
                            : 'Saved time not recorded'}
                        </Text>
                        <Text style={{ whiteSpace: 'pre-wrap', marginTop: 4, display: 'block' }}>
                          {note.content}
                        </Text>
                      </div>
                    );
                  })}
                </Space>
              ) : (
                <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                  No documentation saved yet.
                </Text>
              )}
              <Divider />
              <Text strong>Activity History</Text>
              {viewActivityHistory.length > 0 ? (
                <div className="blotter-history-scroll" style={{ marginTop: 16 }}>
                  <Timeline style={{ margin: 0 }}>
                    {viewActivityHistory.map((activity, index) => {
                      const activityDate = activity.createdAt ? moment(activity.createdAt) : null;
                      const activityStatusLabel = activity.status ? getStatusLabel(activity.status) : null;
                      return (
                        <Timeline.Item key={activity._id || `${activity.action || 'activity'}-${activity.createdAt || index}`}>
                          <Space direction="vertical" size={2}>
                            <Space wrap>
                              <Text strong>{activity.action || 'Activity recorded'}</Text>
                              {activityStatusLabel && !['New', 'Ongoing'].includes(activityStatusLabel) && (
                                <Tag color={getStatusColor(activity.status)}>
                                  {activityStatusLabel}
                                </Tag>
                              )}
                            </Space>
                            {activity.details && <Text>{activity.details}</Text>}
                            <Text type="secondary">
                              {activity.actorName || 'Actor not recorded'}
                              {' · '}
                              {activityDate?.isValid()
                                ? activityDate.format('MMMM DD, YYYY hh:mm A')
                                : 'Time not recorded'}
                            </Text>
                          </Space>
                        </Timeline.Item>
                      );
                    })}
                  </Timeline>
                </div>
              ) : (
                <Text type="secondary" style={{ display: 'block', marginTop: 8 }}>
                  No activity has been recorded.
                </Text>
              )}
            </Card>

          </div>
        )}
      </Modal>

      <Modal
        visible={rescheduleModalVisible}
        title={viewBlotter?.status === 'ongoing-no-mediation' ? 'Reschedule Meeting' : 'Reschedule Mediation'}
        onCancel={() => setRescheduleModalVisible(false)}
        onOk={handleRescheduleSubmit}
        okText="Save New Schedule"
        confirmLoading={rescheduleLoading}
        maskClosable={false}
      >
        <Text type="secondary">
          The new date and time will be saved to the blotter and reflected in the Calendar.
        </Text>
        <Form layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="New Date" required>
            <DatePicker
              value={rescheduleDate}
              onChange={setRescheduleDate}
              format="MMMM DD, YYYY"
              disabledDate={(date) => (
                Boolean(date && (
                  date.startOf('day').isBefore(dayjs().startOf('day'))
                  || (viewMediationWindow && (
                    date.isBefore(viewMediationWindow.start, 'day')
                    || date.isAfter(viewMediationWindow.end, 'day')
                  ))
                ))
              )}
              style={{ width: '100%' }}
            />
          </Form.Item>
          <Form.Item label="Time Slot" required>
            <Radio.Group
              value={rescheduleTime}
              onChange={(event) => setRescheduleTime(event.target.value)}
            >
              {MEDIATION_SLOT_OPTIONS.map((slot) => (
                <Radio.Button key={slot.value} value={slot.value}>
                  {slot.label}
                </Radio.Button>
              ))}
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Resend Certificate to File Action"
        visible={Boolean(resendCertificateDraft)}
        onCancel={() => !resendCertificateLoading && setResendCertificateDraft(null)}
        footer={[
          <Button
            key="cancel"
            disabled={resendCertificateLoading}
            onClick={() => setResendCertificateDraft(null)}
          >
            Cancel
          </Button>,
          <Button
            key="resend"
            type="primary"
            icon={<MailOutlined />}
            loading={resendCertificateLoading}
            disabled={!resendCertificateRecipientTypes.length}
            onClick={handleResendCertificate}
          >
            Resend Certificate
          </Button>
        ]}
      >
        {resendCertificateDraft && (
          <Form layout="vertical">
            <Text type="secondary">
              The saved certificate will be emailed and recorded under Sent Documents.
            </Text>
            <Form.Item label="Email Certificate To" required style={{ marginTop: 16 }}>
              <Checkbox.Group
                value={resendCertificateRecipientTypes}
                onChange={setResendCertificateRecipientTypes}
                disabled={resendCertificateLoading}
              >
                <Space direction="vertical">
                  <Checkbox value="complainant">Complainant</Checkbox>
                  <Checkbox value="defendant">Defendant</Checkbox>
                </Space>
              </Checkbox.Group>
            </Form.Item>
            {resendCertificateRecipientTypes.includes('complainant') && (
              <Form.Item label="Complainant Email" required>
                <Input
                  type="email"
                  value={resendCertificateDraft.complainantEmail}
                  onChange={(event) => setResendCertificateDraft((current) => ({
                    ...current,
                    complainantEmail: event.target.value
                  }))}
                  disabled={resendCertificateLoading}
                />
              </Form.Item>
            )}
            {resendCertificateRecipientTypes.includes('defendant') && (
              <Form.Item label="Defendant Email" required>
                <Input
                  type="email"
                  value={resendCertificateDraft.defendantEmail}
                  onChange={(event) => setResendCertificateDraft((current) => ({
                    ...current,
                    defendantEmail: event.target.value
                  }))}
                  disabled={resendCertificateLoading}
                />
              </Form.Item>
            )}
          </Form>
        )}
      </Modal>

      <Modal
        title="Resident Details"
        open={residentDetailsVisible}
        onCancel={handleCloseResidentDetails}
        footer={[
          <Button key="close" onClick={handleCloseResidentDetails}>
            Close
          </Button>
        ]}
        width={900}
      >
        {residentDetailsLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
            <Spin />
          </div>
        ) : residentDetailsError ? (
          <Alert type="error" showIcon message="Unable to load resident details" description={residentDetailsError} />
        ) : residentDetailsUser && (
          <div>
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <Avatar
                size={88}
                src={resolveApiAssetUrl(residentDetailsUser.profilePicture) || undefined}
                icon={<UserOutlined />}
              />
            </div>
            <p>
              <strong>Name:</strong> {residentDetailsUser.firstName} {residentDetailsUser.middleName ? `${residentDetailsUser.middleName} ` : ''}{residentDetailsUser.lastName}
              <VerifiedBadge user={residentDetailsUser} />
            </p>
            <p><strong>Date of Birth:</strong> {residentDetailsUser.dateOfBirth ? new Date(residentDetailsUser.dateOfBirth).toLocaleDateString() : 'N/A'}</p>
            <p><strong>Occupation:</strong> {residentDetailsUser.occupation || 'N/A'}</p>
            <p><strong>Email:</strong> {residentDetailsUser.email || 'N/A'}</p>
            <p><strong>Phone:</strong> {residentDetailsUser.phoneNumber || 'N/A'}</p>
            <p><strong>Street:</strong> {residentDetailsUser.address?.street || 'N/A'}</p>
            <p><strong>Purok:</strong> {residentDetailsUser.address?.purok || 'N/A'}</p>
            <p><strong>Barangay:</strong> {residentDetailsUser.address?.barangay || 'N/A'}</p>
            <p><strong>City:</strong> {residentDetailsUser.address?.city || 'N/A'}</p>
            <p><strong>Province:</strong> {residentDetailsUser.address?.province || 'N/A'}</p>
            <p><strong>Zip Code:</strong> {residentDetailsUser.address?.zipCode || 'N/A'}</p>
            <p><strong>Verification:</strong> {residentDetailsUser.verificationStatus || (residentDetailsUser.isVerified ? 'verified' : 'pending')}</p>
            <p><strong>Verified At:</strong> {residentDetailsUser.verifiedAt ? new Date(residentDetailsUser.verifiedAt).toLocaleString() : 'N/A'}</p>
            {!residentDetailsUser.isDeleted && (
              <p>
                <strong>Authenticator:</strong>{' '}
                <Tag color={residentAuthenticatorLinked ? 'green' : 'default'}>
                  {residentAuthenticatorLinked ? 'Linked' : 'Not linked'}
                </Tag>
              </p>
            )}
            <p><strong>Valid ID:</strong></p>
            {residentDetailsUser.idDocumentUrl ? (
              <img
                src={resolveApiAssetUrl(residentDetailsUser.idDocumentUrl)}
                alt="Resident identification document"
                style={{ display: 'block', maxWidth: '100%', maxHeight: 320, objectFit: 'contain', border: '1px solid #f0f0f0', marginBottom: 16 }}
              />
            ) : <p>No ID image attached</p>}
            <p>
              <strong>Status:</strong>{' '}
              <Tag color={residentDetailsUser.isDeleted ? 'red' : (residentDetailsUser.isActive ? 'green' : 'orange')}>
                {residentDetailsUser.isDeleted ? 'Recently Deleted' : (residentDetailsUser.isActive ? 'Active' : 'Inactive')}
              </Tag>
            </p>
            <p><strong>Joined:</strong> {residentDetailsUser.createdAt ? new Date(residentDetailsUser.createdAt).toLocaleString() : 'N/A'}</p>
            {residentDetailsUser.deletedAt && (
              <p><strong>Deleted At:</strong> {new Date(residentDetailsUser.deletedAt).toLocaleString()}</p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        visible={attachmentPreviewVisible}
        onCancel={handleAttachmentPreviewCancel}
        footer={null}
        width={900}
        title={attachmentPreview?.filename || attachmentPreview?.originalName || 'Attachment Preview'}
      >
        {attachmentPreview && !getAttachmentUrl(attachmentPreview) && attachmentPreview.body && (
          <iframe
            title={attachmentPreview?.filename || 'Sent document preview'}
            srcDoc={attachmentPreview.body}
            sandbox=""
            style={{ width: '100%', height: '75vh', border: '1px solid #f0f0f0', borderRadius: 8 }}
          />
        )}
        {attachmentPreview && getAttachmentUrl(attachmentPreview) && (
          isVideoAttachment(attachmentPreview) ? (
            <video
              src={getAttachmentUrl(attachmentPreview)}
              controls
              style={{ width: '100%', maxHeight: '75vh', borderRadius: 8, backgroundColor: '#000' }}
            />
          ) : (
            <img
              src={getAttachmentUrl(attachmentPreview)}
              alt={attachmentPreview?.filename || attachmentPreview?.originalName || 'Attachment Preview'}
              style={{ width: '100%', maxHeight: '75vh', objectFit: 'contain' }}
            />
          )
        )}
      </Modal>
    </div>
  );
};

export default BlotterManagement;
