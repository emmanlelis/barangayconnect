import { InfoCircleOutlined } from '@ant-design/icons';
import { Button, Modal, Table, Tooltip, Typography } from 'antd';
import { useState } from 'react';

const kpFormSections = [
  {
    title: '1. Lupon Organization & Administration (Setup Stage)',
    forms: [
      {
        form: 'KP Form No. 1',
        name: 'Notice to Constitute the Lupon',
        description: 'Posted publicly by the Punong Barangay to inform residents of the proposed Lupon members and invite endorsements or oppositions.'
      },
      {
        form: 'KP Form No. 2',
        name: 'Appointment',
        description: 'Signed by the Punong Barangay to formally appoint a qualified resident as a member of the Lupon.'
      },
      {
        form: 'KP Form No. 3',
        name: 'Notice of Appointment',
        description: 'Issued to notify each selected resident of their official appointment to the Lupon.'
      },
      {
        form: 'KP Form No. 4',
        name: 'List of Appointed Lupon Members',
        description: 'Posted publicly in the barangay showing the finalized roster of Lupon members serving the three-year term.'
      },
      {
        form: 'KP Form No. 5',
        name: 'Oath of Office',
        description: 'Signed and sworn by an appointed Lupon member before assuming duties.'
      },
      {
        form: 'KP Form No. 6',
        name: 'Withdrawal of Appointment',
        description: 'Used if the Punong Barangay withdraws an appointment (with the required concurrence of the majority of the Lupon members).'
      }
    ]
  },
  {
    title: '2. Filing, Mediation & Conciliation (Active Case Stage)',
    forms: [
      {
        form: 'KP Form No. 7',
        name: 'Complaint',
        description: 'Filed by the complainant (or encoded by the Barangay Secretary) to formally initiate a barangay blotter/dispute case.'
      },
      {
        form: 'KP Form No. 8',
        name: 'Notice of Hearing (Mediation Process)',
        description: 'Issued to the complainant directing them to appear before the Punong Barangay for the initial mediation hearing.'
      },
      {
        form: 'KP Form No. 9',
        name: 'Summons',
        description: 'Served to the respondent (with a copy of the complaint attached) requiring them to appear for mediation/conciliation, along with the return of service on page 2.'
      },
      {
        form: 'KP Form No. 10',
        name: 'Notice for Constitution of Pangkat',
        description: 'Sent to both parties when mediation fails, scheduling a meeting to choose the 3-member Pangkat ng Tagapagkasundo.'
      },
      {
        form: 'KP Form No. 11',
        name: 'Notice to Chosen Pangkat Member',
        description: 'Issued to inform a Lupon member that they have been chosen to serve on the Pangkat for a specific case.'
      },
      {
        form: 'KP Form No. 12',
        name: 'Notice of Hearing (Conciliation Proceedings)',
        description: 'Sent to both parties directing them to appear before the Pangkat for formal conciliation hearings.'
      },
      {
        form: 'KP Form No. 13',
        name: 'Subpoena',
        description: 'Issued by the Punong Barangay or Pangkat Chairperson to compel a witness to appear and testify at a hearing.'
      }
    ]
  },
  {
    title: '3. Arbitration & Settlement (Resolution Stage)',
    forms: [
      {
        form: 'KP Form No. 14',
        name: 'Agreement for Arbitration',
        description: 'Signed when both parties agree to let the Punong Barangay or Pangkat decide the dispute instead of continuing mediation/conciliation.'
      },
      {
        form: 'KP Form No. 15',
        name: 'Arbitration Award',
        description: 'The written decision issued after arbitration proceedings (typically within 15 days).'
      },
      {
        form: 'KP Form No. 16',
        name: 'Amicable Settlement',
        description: 'Written agreement signed by both parties when a dispute is successfully resolved during mediation or conciliation.'
      },
      {
        form: 'KP Form No. 17',
        name: 'Repudiation',
        description: 'Sworn statement filed within the statutory window by a party seeking to back out of a settlement or arbitration agreement on grounds of fraud, violence, or intimidation.'
      }
    ]
  },
  {
    title: '4. Non-Appearance, Certifications & Execution (Escalation & Closure Stage)',
    forms: [
      {
        form: 'KP Form No. 18',
        name: 'Notice of Hearing for Complainant (re: Failure to Appear)',
        description: 'Sent when the complainant fails to appear at a scheduled hearing, requiring them to explain why the case should not be dismissed.'
      },
      {
        form: 'KP Form No. 19',
        name: 'Notice of Hearing for Respondent (re: Failure to Appear)',
        description: 'Sent when the respondent fails to appear at a scheduled hearing, requiring them to explain their absence and why counterclaims should not be barred.'
      },
      {
        form: 'KP Form No. 20',
        name: 'Certificate to File Action (from Lupon Secretary)',
        description: 'Issued when a case has already been settled/arbitrated but was subsequently repudiated, allowing the complainant to file in court.'
      },
      {
        form: 'KP Form No. 20 A',
        name: 'Certificate to File Action (from Pangkat Secretary)',
        description: 'Issued when both mediation and Pangkat conciliation failed to reach a settlement, allowing the dispute to proceed to court.'
      },
      {
        form: 'KP Form No. 20 B',
        name: 'Certificate to File Action',
        description: 'Issued when mediation failed and the respondent willfully failed or refused to appear before the Pangkat without justifiable reason.'
      },
      {
        form: 'KP Form No. 21',
        name: 'Certificate to Bar Action',
        description: 'Issued when the complainant willfully refuses to appear without valid reason, barring them from filing the same action in court.'
      },
      {
        form: 'KP Form No. 22',
        name: 'Certificate to Bar Counterclaim',
        description: 'Issued when the respondent willfully refuses to appear without valid reason, barring them from filing a counterclaim arising from the complaint.'
      },
      {
        form: 'KP Form No. 23',
        name: 'Motion for Execution',
        description: 'Filed by the prevailing party to request enforcement if the other party fails to comply with an Amicable Settlement or Arbitration Award.'
      },
      {
        form: 'KP Form No. 24',
        name: 'Notice of Hearing (re: Motion for Execution)',
        description: 'Issued to notify both parties of the hearing date to address the filed Motion for Execution.'
      },
      {
        form: 'KP Form No. 25',
        name: 'Notice of Execution',
        description: 'Issued to formally enforce the terms of the settlement or arbitration award.'
      }
    ]
  }
];

const columns = [
  {
    title: 'KP Form',
    dataIndex: 'form',
    key: 'form',
    width: 145
  },
  {
    title: 'Form Name',
    dataIndex: 'name',
    key: 'name',
    width: 280
  },
  {
    title: 'Description',
    dataIndex: 'description',
    key: 'description'
  }
];

function KPFormsInfoButton() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      <Tooltip title="KP Forms reference">
        <Button
          type="text"
          size="small"
          shape="circle"
          aria-label="View KP Forms reference"
          icon={<InfoCircleOutlined />}
          onClick={() => setIsOpen(true)}
        />
      </Tooltip>
      <Modal
        title="Katarungang Pambarangay Forms Reference"
        open={isOpen}
        onCancel={() => setIsOpen(false)}
        footer={null}
        width={1100}
        bodyStyle={{ maxHeight: '70vh', overflowY: 'auto' }}
      >
        <Typography.Paragraph>
          Use this guide to identify the purpose of each KP form and the stage
          of the barangay justice process where it is commonly used.
        </Typography.Paragraph>
        {kpFormSections.map((section) => (
          <section key={section.title}>
            <Typography.Title level={5}>{section.title}</Typography.Title>
            <Table
              bordered
              columns={columns}
              dataSource={section.forms}
              pagination={false}
              rowKey="form"
              scroll={{ x: 850 }}
              size="small"
            />
          </section>
        ))}
      </Modal>
    </>
  );
}

export default KPFormsInfoButton;
