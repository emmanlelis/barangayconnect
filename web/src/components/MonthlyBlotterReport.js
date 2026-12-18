import { DownloadOutlined, FileTextOutlined, PrinterOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Empty,
  Modal,
  Row,
  Space,
  Spin,
  Tag,
  Typography,
  message
} from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { adminAPI } from '../services/api';
import {
  buildMonthlyBlotterReportCsv,
  buildMonthlyBlotterReportHtml,
  getReportStatusLabel,
  formatDate
} from '../utils/monthlyBlotterReport';

const { Paragraph, Text, Title } = Typography;

const getStatusColor = (status) => ({
  new: 'purple',
  ongoing: 'orange',
  'ongoing-no-mediation': 'orange',
  'ongoing-2nd': 'orange',
  'ongoing-3rd': 'orange',
  lupon: 'cyan',
  resolved: 'green',
  'no-show': 'red',
  'certificate-action': 'purple'
}[status] || 'default');

const getClassification = (record) => (
  [record.classification?.category, record.classification?.subCategory]
    .filter(Boolean)
    .join(' / ') || 'Not recorded'
);

const getActionLabel = (action) => (
  [
    formatDate(action.createdAt, true),
    action.action,
    action.status ? `Status: ${getReportStatusLabel(action.status)}` : '',
    action.details,
    action.actorName ? `By: ${action.actorName}` : ''
  ].filter(Boolean).join(' - ')
);

const getNoteLabel = (note) => (
  [formatDate(note.savedAt, true), note.content].filter(Boolean).join(': ')
);

const ReportField = ({ label, value }) => (
  <Paragraph style={{ marginBottom: 8, overflowWrap: 'anywhere' }}>
    <Text strong>{label}: </Text>
    <span style={{ whiteSpace: 'pre-wrap' }}>{value || 'Not recorded'}</span>
  </Paragraph>
);

const MonthlyBlotterReport = () => {
  const [selectedMonth, setSelectedMonth] = useState(dayjs());
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(false);

  const periodLabel = report
    ? dayjs([report.year, report.month - 1]).format('MMMM YYYY')
    : selectedMonth.format('MMMM YYYY');

  const handleGenerateReport = async () => {
    if (!selectedMonth?.isValid()) {
      message.error('Select a valid reporting month');
      return;
    }

    setReportLoading(true);
    try {
      const response = await adminAPI.getMonthlyBlotterReport({
        month: selectedMonth.month() + 1,
        year: selectedMonth.year()
      });
      const reportData = response.data?.data;
      if (!response.data?.success || !Array.isArray(reportData?.cases) || !Number.isFinite(reportData?.totalCases)) {
        throw new Error(response.data?.message || 'Unexpected response while generating the report');
      }

      setReport(reportData);
      setPreviewVisible(true);
    } catch (error) {
      console.error('Failed to generate monthly blotter report:', error);
      message.error(error.response?.data?.message || error.message || 'Failed to generate monthly blotter report');
    } finally {
      setReportLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (!report) return;

    const csv = buildMonthlyBlotterReportCsv(report, periodLabel);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `barangay-blotter-report-${report.year}-${String(report.month).padStart(2, '0')}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintReport = () => {
    if (!report) return;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      message.error('Allow pop-ups to print or save this report as a PDF');
      return;
    }

    printWindow.document.open();
    printWindow.document.write(buildMonthlyBlotterReportHtml(report, periodLabel));
    printWindow.document.close();
    printWindow.focus();
    window.setTimeout(() => printWindow.print(), 250);
  };

  return (
    <>
      <Card
        title={<><FileTextOutlined /> Monthly PNP/DILG Blotter Report</>}
        style={{ marginBottom: 24 }}
      >
        <Row gutter={[16, 16]} align="middle">
          <Col xs={24} md={12}>
            <Text>
              Prepare a case-by-case report for the selected month. Cases are selected by entry date.
            </Text>
          </Col>
          <Col xs={24} md={12}>
            <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
              <DatePicker
                picker="month"
                format="MMMM YYYY"
                value={selectedMonth}
                onChange={(value) => value && setSelectedMonth(value)}
                allowClear={false}
                aria-label="Reporting month"
              />
              <Button
                type="primary"
                icon={<FileTextOutlined />}
                loading={reportLoading}
                onClick={handleGenerateReport}
              >
                Generate Report
              </Button>
            </Space>
          </Col>
          <Col span={24}>
            <Alert
              type="info"
              showIcon
              message="This report includes party contact details and staff notes. Share it only with authorized recipients."
            />
          </Col>
        </Row>
      </Card>

      <Modal
        title={`Monthly Incident / Blotter Summary - ${periodLabel}`}
        open={previewVisible}
        onCancel={() => setPreviewVisible(false)}
        width={1100}
        footer={[
          <Button key="close" onClick={() => setPreviewVisible(false)}>
            Close
          </Button>,
          <Button key="csv" icon={<DownloadOutlined />} onClick={handleExportCsv}>
            Export CSV
          </Button>,
          <Button key="print" type="primary" icon={<PrinterOutlined />} onClick={handlePrintReport}>
            Print / Save as PDF
          </Button>
        ]}
      >
        {report && (
          <div style={{ maxHeight: '70vh', overflowY: 'auto', paddingRight: 8 }}>
            <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
              <Descriptions.Item label="Reporting Period">{periodLabel}</Descriptions.Item>
              <Descriptions.Item label="Total Cases">{report.totalCases}</Descriptions.Item>
            </Descriptions>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              message="Party contact information and staff notes are included. Handle this report as confidential."
            />
            {report.cases.length === 0 ? (
              <Empty description="No blotter cases were recorded during this reporting period" />
            ) : report.cases.map((record) => (
              <Card
                key={record.id || record.caseNumber}
                size="small"
                title={
                  <Space wrap>
                    <Text strong>Case / Entry ID: {record.caseNumber || 'Not recorded'}</Text>
                    <Tag color={getStatusColor(record.currentStatus)}>
                      {getReportStatusLabel(record.currentStatus)}
                    </Tag>
                  </Space>
                }
                style={{ marginBottom: 16 }}
              >
                <Descriptions bordered size="small" column={2} style={{ marginBottom: 16 }}>
                  <Descriptions.Item label="Entry Date">{formatDate(record.entryDate) || 'Not recorded'}</Descriptions.Item>
                  <Descriptions.Item label="Incident Date">{formatDate(record.incidentDate) || 'Not recorded'}</Descriptions.Item>
                  <Descriptions.Item label="Classification">{getClassification(record)}</Descriptions.Item>
                  <Descriptions.Item label="Incident Location">{record.location || 'Not recorded'}</Descriptions.Item>
                </Descriptions>

                <Row gutter={[16, 8]}>
                  <Col xs={24} md={12}>
                    <Title level={5}>Complainant</Title>
                    <ReportField label="Name" value={record.complainant?.name} />
                    <ReportField label="Phone" value={record.complainant?.phoneNumber} />
                    <ReportField label="Email" value={record.complainant?.email} />
                    <ReportField label="Address" value={record.complainant?.address} />
                  </Col>
                  <Col xs={24} md={12}>
                    <Title level={5}>Respondent</Title>
                    <ReportField label="Name" value={record.respondent?.name} />
                    <ReportField label="Phone" value={record.respondent?.phoneNumber} />
                    <ReportField label="Email" value={record.respondent?.email} />
                    <ReportField label="Address" value={record.respondent?.address} />
                  </Col>
                </Row>

                <Title level={5}>Narrative / Facts of the Case</Title>
                <ReportField label="Narrative" value={record.narrative} />

                <Title level={5}>Action Taken &amp; Current Status</Title>
                <ReportField label="Resolution" value={record.resolution} />
                <Title level={5}>Action History</Title>
                {record.actionHistory.length > 0
                  ? record.actionHistory.map((action, index) => (
                    <ReportField
                      key={`${record.id}-action-${index}`}
                      label={`Action ${index + 1}`}
                      value={getActionLabel(action)}
                    />
                  ))
                  : <Text type="secondary">No actions recorded</Text>}

                <Title level={5}>Staff Notes</Title>
                {record.staffNotes.length > 0
                  ? record.staffNotes.map((note, index) => (
                    <ReportField
                      key={`${record.id}-note-${index}`}
                      label={`Note ${index + 1}`}
                      value={getNoteLabel(note)}
                    />
                  ))
                  : <Text type="secondary">No staff notes recorded</Text>}
              </Card>
            ))}
          </div>
        )}
      </Modal>
    </>
  );
};

export default MonthlyBlotterReport;
