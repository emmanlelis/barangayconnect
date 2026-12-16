import { CheckCircleFilled } from '@ant-design/icons';
import { Tooltip } from 'antd';

const VerifiedBadge = ({ user }) => {
  const isVerified = user?.verificationStatus === 'verified' || user?.isVerified === true;
  if (!isVerified) return null;

  return (
    <Tooltip title="Account verified by the Barangay Secretary">
      <span
        role="img"
        aria-label="Verified account"
        style={{ color: '#16a34a', marginLeft: 6, verticalAlign: 'middle' }}
      >
        <CheckCircleFilled />
      </span>
    </Tooltip>
  );
};

export default VerifiedBadge;
