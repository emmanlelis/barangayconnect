import React from 'react';
import { Button, Card, Space, Typography } from 'antd';
import { DownloadOutlined, ExportOutlined } from '@ant-design/icons';
import './KatarungangPambarangay.css';

const handbookUrl = '/katarungang-pambarangay-handbook.pdf';

function KatarungangPambarangay() {
  return (
    <main className="kp-handbook-page">
      <Card className="kp-handbook-card">
        <div className="kp-handbook-heading">
          <div>
            <Typography.Paragraph>
              A reference guide for the Barangay Secretary and administrators on
              barangay justice processes and forms.
            </Typography.Paragraph>
          </div>
          <Space wrap>
            <Button
              href={handbookUrl}
              target="_blank"
              rel="noreferrer"
              icon={<ExportOutlined />}
            >
              Open in new tab
            </Button>
            <Button
              href={handbookUrl}
              download="Katarungang-Pambarangay-Handbook.pdf"
              icon={<DownloadOutlined />}
              type="primary"
            >
              Download PDF
            </Button>
          </Space>
        </div>

        <iframe
          className="kp-handbook-viewer"
          src={handbookUrl}
          title="Katarungang Pambarangay: A Handbook"
        />

        <Typography.Paragraph className="kp-handbook-attribution">
          <strong>Source:</strong> <em>Katarungang Pambarangay: A Handbook</em>,
          published in 2004 by the Philippines-Canada Local Government Support
          Program (LGSP). Writers: Maricel Vigo and Atty. Marlon Manuel (SALIGAN).
          Included for non-commercial reference with credit to the publisher.
          This handbook is a reference document; consult current laws and
          official guidance for up-to-date requirements.
        </Typography.Paragraph>
      </Card>
    </main>
  );
}

export default KatarungangPambarangay;
