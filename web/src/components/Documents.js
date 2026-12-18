import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Card,
  Typography,
  Form,
  Input,
  Button,
  Space,
  message,
  Spin,
  Row,
  Col,
  List,
  Tag,
  Empty,
  Popconfirm,
  Modal,
  Select
} from 'antd';
import {
  FileTextOutlined,
  SaveOutlined,
  ReloadOutlined,
  PlusOutlined,
  DeleteOutlined,
  EditOutlined,
  SearchOutlined
} from '@ant-design/icons';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { adminAPI } from '../services/api';
import {
  finishSignatureOverlayDrag,
  moveSignatureOverlayDrag,
  startSignatureOverlayDrag
} from '../utils/signatureOverlay';
import { sortDocumentTemplatesByName } from '../utils/documentTemplates';

const { Title, Text, Paragraph } = Typography;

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

const stripHtmlTags = (html = '') => {
  if (!html) return '';
  return String(html)
    .replace(/<[^>]*>/g, '')
    .trim();
};

const isBodyContentEmpty = (bodyHtml = '') => {
  const cleanText = stripHtmlTags(bodyHtml);
  if (cleanText && cleanText.length > 0) {
    return false;
  }

  return !/<img\b[^>]*>/i.test(String(bodyHtml || ''));
};

const resolveApiAssetUrl = (assetUrl) => {
  if (!assetUrl || /^https?:\/\//i.test(assetUrl) || assetUrl.startsWith('data:')) {
    return assetUrl;
  }

  const apiOrigin = process.env.REACT_APP_API_URL
    ? process.env.REACT_APP_API_URL.replace(/\/api\/?$/, '')
    : `${window.location.protocol}//${window.location.hostname}:5000`;
  const normalizedPath = String(assetUrl).replace(/\\/g, '/');
  const localUploadsMatch = normalizedPath.match(/(?:^|\/)uploads\/([^/]+)$/i);
  if (localUploadsMatch) {
    return `${apiOrigin}/uploads/${encodeURIComponent(localUploadsMatch[1])}`;
  }

  return `${apiOrigin}${normalizedPath.startsWith('/') ? normalizedPath : `/${normalizedPath}`}`;
};

const resolveUploadedImageUrl = (uploadResponse) => resolveApiAssetUrl(
  uploadResponse?.data?.data?.image?.url
  || uploadResponse?.data?.data?.image?.secure_url
  || uploadResponse?.data?.data?.image?.secureUrl
  || uploadResponse?.data?.data?.image?.path
  || ''
);

const Documents = () => {
  const [form] = Form.useForm();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState('');
  const [templateSearch, setTemplateSearch] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [activeTemplateKey, setActiveTemplateKey] = useState('');
  const [signatureModalVisible, setSignatureModalVisible] = useState(false);
  const [savedSignatures, setSavedSignatures] = useState([]);
  const [signaturesLoading, setSignaturesLoading] = useState(false);
  const [signatureName, setSignatureName] = useState('');
  const [signatureSaving, setSignatureSaving] = useState(false);
  const [signatureDeletingId, setSignatureDeletingId] = useState('');
  const [selectedSignatureId, setSelectedSignatureId] = useState('');
  const [isDrawingSignature, setIsDrawingSignature] = useState(false);
  const [hasSignatureInk, setHasSignatureInk] = useState(false);

  const bodyEditorRef = useRef(null);
  const signatureCanvasRef = useRef(null);
  const signatureDragRef = useRef(null);

  const watchedBodyTemplate = Form.useWatch('bodyTemplate', form);

  const currentTemplate = useMemo(() => (
    templates.find((item) => item.key === activeTemplateKey) || null
  ), [templates, activeTemplateKey]);

  const filteredTemplates = useMemo(() => {
    const searchText = templateSearch.trim().toLowerCase();
    if (!searchText) {
      return templates;
    }

    return templates.filter((template) => (
      [template.name, template.description, template.subjectTemplate]
        .some((value) => String(value || '').toLowerCase().includes(searchText))
    ));
  }, [templates, templateSearch]);

  const loadTemplates = useCallback(async () => {
    try {
      setLoading(true);
      const response = await adminAPI.getDocumentTemplates();
      if (!response?.data?.success) {
        throw new Error('Failed to load templates');
      }

      const nextTemplates = sortDocumentTemplatesByName(response.data.data?.templates || []);
      setTemplates(nextTemplates);

      if (!isCreating) {
        if (nextTemplates.length === 0) {
          setActiveTemplateKey('');
          return;
        }

        const stillExists = nextTemplates.some((item) => item.key === activeTemplateKey);
        if (!activeTemplateKey || !stillExists) {
          setActiveTemplateKey(nextTemplates[0].key);
        }
      }
    } catch (error) {
      console.error('Failed to load templates:', error);
      message.error(error?.response?.data?.message || 'Failed to load document templates');
    } finally {
      setLoading(false);
    }
  }, [activeTemplateKey, isCreating]);

  const loadSignatures = useCallback(async () => {
    try {
      setSignaturesLoading(true);
      const response = await adminAPI.getDocumentSignatures();
      if (!response?.data?.success) {
        throw new Error(response?.data?.message || 'Failed to load saved signatures');
      }

      setSavedSignatures(response.data.data?.signatures || []);
    } catch (error) {
      console.error('Failed to load saved signatures:', error);
      message.error(error?.response?.data?.message || error.message || 'Failed to load saved signatures');
    } finally {
      setSignaturesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    loadSignatures();
  }, [loadSignatures]);

  useEffect(() => {
    if (isCreating) {
      return;
    }

    if (!currentTemplate) {
      form.resetFields();
      return;
    }

    form.setFieldsValue({
      name: currentTemplate.name || '',
      description: currentTemplate.description || '',
      subjectTemplate: currentTemplate.subjectTemplate || '',
      bodyTemplate: templateBodyToEditorValue(currentTemplate.bodyTemplate || '')
    });
  }, [currentTemplate, isCreating, form]);

  const handleInsertImageToEditor = useCallback(async () => {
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

        const quill = bodyEditorRef.current?.getEditor();
        if (!quill) {
          message.error('Editor is not ready. Please try again.');
          return;
        }

        const selection = quill.getSelection(true);
        const insertIndex = selection ? selection.index : quill.getLength();
        quill.insertEmbed(insertIndex, 'image', imageUrl, 'user');
        quill.setSelection(insertIndex + 1, 0, 'user');

        const nextHtml = quill.root.innerHTML;
        form.setFieldsValue({ bodyTemplate: nextHtml });
      } catch (error) {
        console.error('Image insert error:', error.response?.data || error);
        message.error(error?.response?.data?.message || 'Failed to upload image');
      }
    };

    input.click();
  }, [form]);

  const editorModules = useMemo(() => ({
    toolbar: {
      container: RICH_TEXT_TOOLBAR,
      handlers: {
        image: handleInsertImageToEditor
      }
    }
  }), [handleInsertImageToEditor]);

  const clearSignaturePad = () => {
    const canvas = signatureCanvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas && context) {
      context.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasSignatureInk(false);
    setIsDrawingSignature(false);
  };

  const getSignatureCanvasPoint = (event) => {
    const canvas = signatureCanvasRef.current;
    const bounds = canvas?.getBoundingClientRect();
    if (!canvas || !bounds?.width || !bounds?.height) {
      return null;
    }

    return {
      x: (event.clientX - bounds.left) * (canvas.width / bounds.width),
      y: (event.clientY - bounds.top) * (canvas.height / bounds.height)
    };
  };

  const handleSignaturePointerDown = (event) => {
    const canvas = signatureCanvasRef.current;
    const context = canvas?.getContext('2d');
    const point = getSignatureCanvasPoint(event);
    if (!canvas || !context || !point) {
      return;
    }

    canvas.setPointerCapture(event.pointerId);
    context.strokeStyle = '#111827';
    context.fillStyle = '#111827';
    context.lineWidth = 5;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.arc(point.x, point.y, 2, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(point.x, point.y);
    setIsDrawingSignature(true);
    setHasSignatureInk(true);
  };

  const handleSignaturePointerMove = (event) => {
    if (!isDrawingSignature) {
      return;
    }

    const canvas = signatureCanvasRef.current;
    const context = canvas?.getContext('2d');
    const point = getSignatureCanvasPoint(event);
    if (!context || !point) {
      return;
    }

    context.lineTo(point.x, point.y);
    context.stroke();
  };

  const finishSignatureStroke = () => {
    signatureCanvasRef.current?.getContext('2d')?.closePath();
    setIsDrawingSignature(false);
  };

  const handleOpenSignatureManager = () => {
    setSignatureName('');
    clearSignaturePad();
    setSignatureModalVisible(true);
    loadSignatures();
  };

  const handleCloseSignatureManager = () => {
    clearSignaturePad();
    setSignatureName('');
    setSignatureModalVisible(false);
  };

  const handleSaveSignature = async () => {
    if (!signatureName.trim()) {
      message.warning('Enter a name for this signature');
      return;
    }
    if (!hasSignatureInk) {
      message.warning('Draw a signature before saving');
      return;
    }

    const canvas = signatureCanvasRef.current;
    if (!canvas) {
      message.error('Signature pad is unavailable. Please try again.');
      return;
    }

    setSignatureSaving(true);
    try {
      const signatureBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Could not create an image from the signature'));
          }
        }, 'image/png');
      });
      const formData = new FormData();
      formData.append('image', signatureBlob, 'document-signature.png');

      const uploadResponse = await adminAPI.uploadSingleImage(formData);
      const imageUrl = resolveUploadedImageUrl(uploadResponse);
      if (!imageUrl) {
        throw new Error('Signature image upload completed without returning an image URL');
      }

      const response = await adminAPI.createDocumentSignature({
        name: signatureName.trim(),
        imageUrl
      });
      if (!response?.data?.success || !response.data.data?.signature) {
        throw new Error(response?.data?.message || 'Failed to save signature');
      }

      setSavedSignatures((current) => [response.data.data.signature, ...current]);
      setSignatureName('');
      clearSignaturePad();
      message.success('Signature saved to the library');
    } catch (error) {
      console.error('Failed to save signature:', error);
      const validationMessage = error?.response?.data?.errors?.[0]?.msg;
      message.error(validationMessage || error?.response?.data?.message || error.message || 'Failed to save signature');
    } finally {
      setSignatureSaving(false);
    }
  };

  const handleDeleteSignature = async (signature) => {
    try {
      setSignatureDeletingId(signature._id);
      const response = await adminAPI.deleteDocumentSignature(signature._id);
      if (!response?.data?.success) {
        throw new Error(response?.data?.message || 'Failed to remove saved signature');
      }

      setSavedSignatures((current) => current.filter((item) => item._id !== signature._id));
      setSelectedSignatureId((current) => (current === signature._id ? '' : current));
      message.success('Signature removed from the library');
    } catch (error) {
      console.error('Failed to delete signature:', error);
      message.error(error?.response?.data?.message || error.message || 'Failed to remove saved signature');
    } finally {
      setSignatureDeletingId('');
    }
  };

  const handleInsertSavedSignature = () => {
    const signature = savedSignatures.find((item) => item._id === selectedSignatureId);
    if (!signature) {
      message.warning('Select a saved signature first');
      return;
    }

    const quill = bodyEditorRef.current?.getEditor();
    if (!quill) {
      message.error('Template editor is not ready. Please try again.');
      return;
    }

    const selection = quill.getSelection(true);
    const insertIndex = selection ? selection.index : quill.getLength();
    const bounds = quill.getBounds(insertIndex);
    const editorBounds = quill.root.getBoundingClientRect();
    const containerBounds = quill.container.getBoundingClientRect();
    const left = bounds
      ? Math.max(0, bounds.left + containerBounds.left - editorBounds.left)
      : 24;
    const top = bounds
      ? Math.max(0, bounds.top + containerBounds.top - editorBounds.top)
      : 24;
    const imageUrl = resolveApiAssetUrl(signature.imageUrl);
    quill.insertEmbed(insertIndex, 'signatureOverlay', {
      imageUrl,
      left,
      top,
      width: 220
    }, 'user');
    quill.setSelection(insertIndex + 1, 0, 'user');

    form.setFieldsValue({ bodyTemplate: quill.root.innerHTML });
    message.success(`${signature.name} signature inserted. Drag it into position.`);
  };

  const handleSignatureOverlayPointerDown = (event) => (
    startSignatureOverlayDrag(event, bodyEditorRef, signatureDragRef)
  );
  const handleSignatureOverlayPointerMove = (event) => (
    moveSignatureOverlayDrag(event, bodyEditorRef, signatureDragRef)
  );
  const finishTemplateSignatureDrag = (event) => (
    finishSignatureOverlayDrag(
      event,
      bodyEditorRef,
      signatureDragRef,
      (content) => form.setFieldsValue({ bodyTemplate: content })
    )
  );

  const startNewTemplate = () => {
    setIsCreating(true);
    setActiveTemplateKey('');
    form.setFieldsValue({
      name: '',
      description: '',
      subjectTemplate: '',
      bodyTemplate: ''
    });
  };

  const selectTemplate = (templateKey) => {
    setIsCreating(false);
    setActiveTemplateKey(templateKey);
  };

  const handleSaveTemplate = async () => {
    try {
      const values = await form.validateFields();

      // Check if body content is actually empty
      if (isBodyContentEmpty(values.bodyTemplate)) {
        message.error('Template body cannot be empty. Please add content to your template.');
        return;
      }

      const payload = {
        name: values.name,
        description: values.description || '',
        subjectTemplate: values.subjectTemplate || '',
        bodyTemplate: values.bodyTemplate || ''
      };

      setSaving(true);

      if (isCreating) {
        const response = await adminAPI.createDocumentTemplate(payload);
        if (!response?.data?.success) {
          throw new Error('Failed to create template');
        }

        const savedTemplate = response.data.data?.template;
        message.success('Template created successfully');
        setIsCreating(false);
        await loadTemplates();
        if (savedTemplate?.key) {
          setActiveTemplateKey(savedTemplate.key);
        }
      } else if (currentTemplate?.key) {
        const response = await adminAPI.updateDocumentTemplate(currentTemplate.key, payload);
        if (!response?.data?.success) {
          throw new Error('Failed to update template');
        }

        const savedTemplate = response.data.data?.template;
        message.success('Template updated successfully');
        setTemplates((prev) => prev.map((item) => (item.key === savedTemplate.key ? savedTemplate : item)));
      }
    } catch (error) {
      if (error?.errorFields) {
        return;
      }

      console.error('Failed to save template:', error);
      const validationDetails = Array.isArray(error?.response?.data?.errors) && error.response.data.errors.length > 0
        ? error.response.data.errors
            .map((item) => item.msg || `${item.param}: invalid value`)
            .join('; ')
        : '';
      const errorMsg = validationDetails
        || error?.response?.data?.details 
        || error.message 
        || 'Failed to save template';
      message.error(errorMsg);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async (template) => {
    try {
      setDeletingKey(template.key);
      const response = await adminAPI.deleteDocumentTemplate(template.key);
      if (!response?.data?.success) {
        throw new Error('Failed to delete template');
      }

      message.success(response.data.message || 'Template deleted successfully');
      if (template.key === activeTemplateKey) {
        setActiveTemplateKey('');
      }
      await loadTemplates();
    } catch (error) {
      console.error('Delete template failed:', error);
      message.error(error?.response?.data?.message || 'Failed to delete template');
    } finally {
      setDeletingKey('');
    }
  };

  if (loading) {
    return (
      <div style={{ padding: 24 }}>
        <Spin />
      </div>
    );
  }

  return (
    <div style={{ padding: 24 }}>
      <Card>
        <Space direction="vertical" style={{ width: '100%' }} size={16}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
            <div>
              <Title level={2} style={{ marginBottom: 4 }}>
                <FileTextOutlined /> Documents
              </Title>
              <Text type="secondary">
                Create, edit, and manage letter templates. Use the editor controls for formatting, alignment, and image insertion.
              </Text>
            </div>
            <Button icon={<EditOutlined />} onClick={handleOpenSignatureManager}>
              Manage eSignatures
            </Button>
          </div>

          <Row gutter={16}>
            <Col xs={24} md={8}>
              <Card
                size="small"
                title="Saved Templates"
                extra={(
                  <Space>
                    <Button size="small" icon={<ReloadOutlined />} onClick={loadTemplates}>Reload</Button>
                    <Button size="small" type="primary" icon={<PlusOutlined />} onClick={startNewTemplate}>New</Button>
                  </Space>
                )}
              >
                <Input
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder="Search templates"
                  value={templateSearch}
                  onChange={(event) => setTemplateSearch(event.target.value)}
                  style={{ marginBottom: 12 }}
                />
                {templates.length === 0 ? (
                  <Empty description="No templates found" />
                ) : filteredTemplates.length === 0 ? (
                  <Empty description="No matching templates" />
                ) : (
                  <div style={{ maxHeight: 'calc(100vh - 290px)', minHeight: 220, overflowY: 'auto', paddingRight: 4 }}>
                    <List
                      dataSource={filteredTemplates}
                      renderItem={(item) => {
                        const isSelected = !isCreating && activeTemplateKey === item.key;
                        const isSystemTemplate = ['subpoena', 'certificate_to_file_action'].includes(item.key);

                        return (
                          <List.Item style={{ padding: 0, border: 'none', marginBottom: 8 }}>
                            <Card
                              size="small"
                              hoverable
                              onClick={() => selectTemplate(item.key)}
                              style={{
                                width: '100%',
                                borderColor: isSelected ? '#7367ff' : undefined,
                                background: isSelected ? '#f3f0ff' : undefined
                              }}
                            >
                              <Space direction="vertical" style={{ width: '100%' }} size={6}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                                  <Text strong>{item.name}</Text>
                                  {isSystemTemplate && <Tag color="purple">System</Tag>}
                                </div>
                                <Text type="secondary" style={{ fontSize: 12 }}>{item.subjectTemplate || 'No subject'}</Text>
                                <div>
                                  <Popconfirm
                                    title={isSystemTemplate ? 'Remove customization and restore default?' : 'Delete this template?'}
                                    onConfirm={() => handleDeleteTemplate(item)}
                                    okText="Delete"
                                    cancelText="Cancel"
                                  >
                                    <Button
                                      size="small"
                                      danger
                                      icon={<DeleteOutlined />}
                                      loading={deletingKey === item.key}
                                      onClick={(event) => event.stopPropagation()}
                                    >
                                      {isSystemTemplate ? 'Reset' : 'Delete'}
                                    </Button>
                                  </Popconfirm>
                                </div>
                              </Space>
                            </Card>
                          </List.Item>
                        );
                      }}
                    />
                  </div>
                )}
              </Card>
            </Col>

            <Col xs={24} md={16}>
              <Card size="small" title={isCreating ? 'New Template' : 'Template Editor'}>
                <Form form={form} layout="vertical">
                  <Form.Item
                    label="Template Name"
                    name="name"
                    rules={[{ required: true, message: 'Template name is required' }]}
                  >
                    <Input maxLength={120} />
                  </Form.Item>

                  <Form.Item label="Description" name="description">
                    <Input maxLength={500} />
                  </Form.Item>

                  <Form.Item label="Subject" name="subjectTemplate">
                    <Input maxLength={200} placeholder="Optional subject line for this template" />
                  </Form.Item>

                  <Form.Item
                    label="Body Template"
                    name="bodyTemplate"
                    rules={[
                      { required: true, message: 'Body template is required' },
                      {
                        validator: (_, value) => {
                          if (isBodyContentEmpty(value)) {
                            return Promise.reject(new Error('Template body cannot be empty. Please add content.'));
                          }
                          return Promise.resolve();
                        }
                      }
                    ]}
                  >
                    <div
                      className="signature-overlay-canvas signature-overlay-editor"
                      style={{ border: '1px solid #d9d9d9', borderRadius: 8, overflow: 'hidden' }}
                      onPointerDownCapture={handleSignatureOverlayPointerDown}
                      onPointerMoveCapture={handleSignatureOverlayPointerMove}
                      onPointerUpCapture={finishTemplateSignatureDrag}
                      onPointerCancelCapture={finishTemplateSignatureDrag}
                    >
                      <ReactQuill
                        ref={bodyEditorRef}
                        theme="snow"
                        value={watchedBodyTemplate || ''}
                        onChange={(content) => form.setFieldsValue({ bodyTemplate: content })}
                        modules={editorModules}
                        formats={RICH_TEXT_FORMATS}
                        placeholder="Write your template content here"
                        style={{ minHeight: 280, background: '#fff' }}
                      />
                    </div>
                  </Form.Item>

                  <Form.Item label="Insert Saved Signature">
                    <Row gutter={8}>
                      <Col flex="auto">
                        <Select
                          style={{ width: '100%' }}
                          value={selectedSignatureId || undefined}
                          placeholder="Select a saved signature"
                          loading={signaturesLoading}
                          options={savedSignatures.map((signature) => ({
                            value: signature._id,
                            label: signature.name
                          }))}
                          onChange={setSelectedSignatureId}
                        />
                      </Col>
                      <Col>
                        <Button
                          onClick={handleInsertSavedSignature}
                          disabled={!selectedSignatureId}
                        >
                          Insert Signature
                        </Button>
                      </Col>
                    </Row>
                    <Text type="secondary" style={{ display: 'block', marginTop: 6 }}>
                      The signature floats above the text without changing its alignment. Drag it into position; the placement is saved with the template.
                    </Text>
                  </Form.Item>

                  <Form.Item style={{ marginBottom: 0 }}>
                    <Space>
                      <Button
                        type="primary"
                        icon={<SaveOutlined />}
                        loading={saving}
                        onClick={handleSaveTemplate}
                      >
                        {isCreating ? 'Create Template' : 'Save Changes'}
                      </Button>
                      <Button icon={<ReloadOutlined />} onClick={loadTemplates}>
                        Reload
                      </Button>
                    </Space>
                  </Form.Item>
                </Form>
              </Card>
            </Col>
          </Row>

          <Card size="small" title="Notes" style={{ background: '#fafafa' }}>
            <Paragraph style={{ marginBottom: 8 }}>
              You can directly format template content (bold, align center, insert images, and saved signatures) using the toolbar.
            </Paragraph>
            <Paragraph style={{ marginBottom: 0 }}>
              Template fields are now manually editable in Letter Generation, so placeholders are optional.
            </Paragraph>
          </Card>
        </Space>
      </Card>

      <Modal
        title="Manage Saved eSignatures"
        visible={signatureModalVisible}
        onCancel={handleCloseSignatureManager}
        footer={null}
        width={900}
      >
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          Draw a signature, give it a clear name, and save it to reuse in document templates.
        </Text>
        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <Card size="small" title="Draw New Signature">
              <Form.Item label="Signature Name" required>
                <Input
                  maxLength={120}
                  value={signatureName}
                  onChange={(event) => setSignatureName(event.target.value)}
                  placeholder="For example: Barangay Chairman"
                />
              </Form.Item>
              <canvas
                ref={signatureCanvasRef}
                width={900}
                height={260}
                aria-label="Draw signature here"
                onPointerDown={handleSignaturePointerDown}
                onPointerMove={handleSignaturePointerMove}
                onPointerUp={finishSignatureStroke}
                onPointerCancel={finishSignatureStroke}
                style={{
                  display: 'block',
                  width: '100%',
                  height: 180,
                  border: '1px solid #d9d9d9',
                  borderRadius: 6,
                  background: '#fff',
                  touchAction: 'none',
                  cursor: 'crosshair'
                }}
              />
              <Text type="secondary" style={{ display: 'block', marginTop: 6 }}>
                Draw with a mouse, touch screen, or stylus.
              </Text>
              <Space style={{ marginTop: 12 }}>
                <Button icon={<ReloadOutlined />} onClick={clearSignaturePad}>
                  Clear
                </Button>
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={signatureSaving}
                  onClick={handleSaveSignature}
                >
                  Save Signature
                </Button>
              </Space>
            </Card>
          </Col>
          <Col xs={24} md={12}>
            <Card
              size="small"
              title="Saved Signatures"
              extra={<Button size="small" icon={<ReloadOutlined />} onClick={loadSignatures}>Reload</Button>}
            >
              <Spin spinning={signaturesLoading}>
                {savedSignatures.length === 0 ? (
                  <Empty description="No saved signatures yet" />
                ) : (
                  <List
                    dataSource={savedSignatures}
                    renderItem={(signature) => (
                      <List.Item
                        key={signature._id}
                        actions={[
                          <Popconfirm
                            key="delete-signature"
                            title="Remove this signature from the library?"
                            description="Signatures already inserted into templates will remain there."
                            onConfirm={() => handleDeleteSignature(signature)}
                            okText="Remove"
                            cancelText="Keep"
                          >
                            <Button
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              loading={signatureDeletingId === signature._id}
                            >
                              Remove
                            </Button>
                          </Popconfirm>
                        ]}
                      >
                        <List.Item.Meta
                          avatar={(
                            <div style={{
                              width: 110,
                              height: 56,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              border: '1px solid #f0f0f0',
                              borderRadius: 4,
                              background: '#fff'
                            }}>
                              <img
                                src={resolveApiAssetUrl(signature.imageUrl)}
                                alt={`${signature.name} signature`}
                                style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                              />
                            </div>
                          )}
                          title={signature.name}
                          description={signature.createdAt
                            ? `Saved ${new Date(signature.createdAt).toLocaleDateString()}`
                            : 'Saved signature'}
                        />
                      </List.Item>
                    )}
                  />
                )}
              </Spin>
            </Card>
          </Col>
        </Row>
      </Modal>
    </div>
  );
};

export default Documents;
